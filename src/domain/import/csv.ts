import Papa from "papaparse";
import { z } from "zod";
import { classify } from "@/domain/classify";
import type { StatementRow, Transaction } from "@/domain/model";

/** Mapped column names; "" means not mapped. */
export const ColumnMappingSchema = z.object({
  date: z.string(),
  description: z.string(),
  balance: z.string(),
  counterparty: z.string(),
  sourceAccount: z.string(),
  reference: z.string(),
  /** MM/DD/YYYY instead of the Nigerian default DD/MM/YYYY. */
  monthFirst: z.boolean(),
  amount: z.discriminatedUnion("kind", [
    /** Money out and money in in separate columns (debit/credit, withdrawal/deposit). */
    z.object({ kind: z.literal("split"), out: z.string(), in: z.string() }),
    /** One column, negative for money out. */
    z.object({ kind: z.literal("signed"), column: z.string() })
  ])
});
export type ColumnMapping = z.infer<typeof ColumnMappingSchema>;

export const SavedMappingSchema = z.object({ fingerprint: z.string().min(1), mapping: ColumnMappingSchema });
export type SavedMapping = z.infer<typeof SavedMappingSchema>;

export interface RowIssue {
  row: number;
  message: string;
  /** Looked like a transaction but couldn't be read — unlike letterhead, totals or zero-amount rows. */
  error: boolean;
}

export interface Parsed {
  rows: StatementRow[];
  issues: RowIssue[];
  /** Plain-language reconciliation results, e.g. "totals matched". */
  checks: string[];
}

export type ImportPreview =
  | { status: "failed"; message: string }
  | { status: "needs_mapping"; message: string; headers: string[]; mapping: ColumnMapping; parsed: Parsed }
  | { status: "ready"; headers: string[]; mapping: ColumnMapping; fingerprint: string; parsed: Parsed };

export const EMPTY_MAPPING: ColumnMapping = {
  date: "",
  description: "",
  balance: "",
  counterparty: "",
  sourceAccount: "",
  reference: "",
  monthFirst: false,
  amount: { kind: "split", out: "", in: "" }
};

export const NEEDS_MAPPING = "We could not confidently read this statement. Confirm the column mapping below.";
const NOTHING: Parsed = { rows: [], issues: [], checks: [] };

const SYNONYMS = {
  date: ["transactiondate", "transdate", "postingdate", "posteddate", "date", "valuedate", "actualtransactiondate"],
  description: ["transactiondetails", "transactiondescription", "narration", "details", "particulars", "description", "remarks", "memo"],
  out: ["debitamount", "debit", "dr", "moneyout", "withdrawal", "withdrawals", "outflow"],
  in: ["creditamount", "credit", "cr", "moneyin", "deposit", "deposits", "inflow"],
  signed: ["amount", "transactionamount", "amt"],
  balance: ["currentbalance", "balance", "runningbalance", "ledgerbalance", "availablebalance"],
  counterparty: ["counterparty", "beneficiary", "payee", "payer", "recipient", "sender"],
  sourceAccount: ["sourceaccount", "account", "accountnumber", "nuban"],
  reference: ["docnum", "docnumber", "reference", "ref", "transactionid", "sessionid"]
} as const;

export const normalizeHeader = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Stable id for a header layout, so a confirmed mapping is reused for the same bank's files. */
export function fingerprint(headers: readonly string[]): string {
  const input = headers.map(normalizeHeader).join("|");
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) hash = ((hash * 33) ^ input.charCodeAt(i)) >>> 0;
  return `csv-${hash.toString(36)}`;
}

interface HeaderRow {
  index: number;
  headers: string[];
  mapping: ColumnMapping;
}

/**
 * Finds the header row (banks put letterheads above it), maps its columns —
 * the user's override, else a saved mapping for this layout, else detected —
 * and reads every row. Bad rows are reported, never fatal; a mapping that
 * reads nothing sensible asks the user to confirm columns instead.
 */
export function previewCsv(csvText: string, saved: readonly SavedMapping[] = [], override?: ColumnMapping): ImportPreview {
  const records = Papa.parse<string[]>(csvText.replace(/^﻿/, "")).data.map((r) => r.map((c) => c.trim()));
  if (!records.some((r) => r.some(Boolean))) return { status: "failed", message: "CSV is empty." };

  const found = override ? findRowFor(records, override) : (findSaved(records, saved) ?? findHeaderRow(records));
  if (!found) {
    const headers = records.find((r) => r.filter(Boolean).length >= 2) ?? [];
    return { status: "needs_mapping", message: NEEDS_MAPPING, headers, mapping: override ?? EMPTY_MAPPING, parsed: NOTHING };
  }
  const { index, headers, mapping } = found;
  const missing = missingColumns(mapping);
  if (missing) return { status: "needs_mapping", message: missing, headers, mapping, parsed: NOTHING };

  const parsed = readRows(records, index, mapping, readMetadata(records.slice(0, index)));
  const failed = parsed.issues.filter((issue) => issue.error).length;
  return parsed.rows.length > failed
    ? { status: "ready", headers, mapping, fingerprint: fingerprint(headers), parsed }
    : { status: "needs_mapping", message: NEEDS_MAPPING, headers, mapping, parsed };
}

export function toTransactions(rows: readonly StatementRow[], importId: string): Transaction[] {
  return rows.map((row, index) => ({
    ...row,
    ...classify(row),
    id: `${importId}-txn-${String(index + 1).padStart(3, "0")}`,
    importId,
    reviewedByUser: false,
    evidence: "none"
  }));
}

const amountColumns = (amount: ColumnMapping["amount"]): string[] => (amount.kind === "split" ? [amount.out, amount.in] : [amount.column]);
const requiredColumns = (m: ColumnMapping): string[] => [m.date, m.description, ...amountColumns(m.amount)];

function missingColumns(m: ColumnMapping): string | null {
  return requiredColumns(m).includes("") ? "Choose the date, description and amount columns before importing." : null;
}

const pick = (headers: readonly string[], synonyms: readonly string[]): string =>
  headers.find((h) => synonyms.includes(normalizeHeader(h))) ?? "";

function detectAmount(headers: readonly string[]): ColumnMapping["amount"] | null {
  const [out, inflow, signed] = [pick(headers, SYNONYMS.out), pick(headers, SYNONYMS.in), pick(headers, SYNONYMS.signed)];
  if (out && inflow) return { kind: "split", out, in: inflow };
  return signed ? { kind: "signed", column: signed } : null;
}

/** The header row in the first 50 with the most recognised columns. */
function findHeaderRow(records: readonly string[][]): HeaderRow | undefined {
  let best: (HeaderRow & { score: number }) | undefined;
  records.slice(0, 50).forEach((headers, index) => {
    const amount = detectAmount(headers);
    const mapping: ColumnMapping = {
      ...EMPTY_MAPPING,
      date: pick(headers, SYNONYMS.date),
      description: pick(headers, SYNONYMS.description),
      balance: pick(headers, SYNONYMS.balance),
      counterparty: pick(headers, SYNONYMS.counterparty),
      sourceAccount: pick(headers, SYNONYMS.sourceAccount),
      reference: pick(headers, SYNONYMS.reference),
      amount: amount ?? EMPTY_MAPPING.amount
    };
    const score = Object.values(mapping).filter((v) => typeof v === "string" && v !== "").length;
    if (amount && mapping.date && mapping.description && score > (best?.score ?? 0)) best = { index, headers, mapping, score };
  });
  return best;
}

function findSaved(records: readonly string[][], saved: readonly SavedMapping[]): HeaderRow | undefined {
  if (saved.length === 0) return undefined;
  for (const [index, headers] of records.slice(0, 50).entries()) {
    const hit = saved.find((s) => s.fingerprint === fingerprint(headers));
    if (hit) return { index, headers, mapping: hit.mapping };
  }
  return undefined;
}

function findRowFor(records: readonly string[][], mapping: ColumnMapping): HeaderRow | undefined {
  const wanted = requiredColumns(mapping).map(normalizeHeader);
  const index = records.findIndex((row) => wanted.every((h) => row.some((cell) => normalizeHeader(cell) === h)));
  const headers = records[index];
  return headers ? { index, headers, mapping } : undefined;
}

interface Metadata {
  bankName: string;
  account: string;
  opening: number | null;
  declaredDebit: number | null;
  declaredCredit: number | null;
}

/** Letterhead lines above the header row: bank, account number, declared totals, opening balance. */
function readMetadata(letterhead: readonly string[][]): Metadata {
  const meta: Metadata = { bankName: "", account: "", opening: null, declaredDebit: null, declaredCredit: null };
  for (const row of letterhead) {
    const line = row.filter(Boolean).join(" ");
    if (!meta.bankName && /\bbank\b/i.test(line)) meta.bankName = line;
    row.forEach((cell, i) => {
      const label = normalizeHeader(cell);
      const value = row.slice(i + 1).find(Boolean) ?? "";
      if (label.includes("nuban") || label.includes("accountnumber")) meta.account = mask(value);
      if (label.includes("totaldebitamount")) meta.declaredDebit = parseAmount(value);
      if (label.includes("totalcreditamount")) meta.declaredCredit = parseAmount(value);
      if (label.includes("openingbalance")) meta.opening = parseAmount(value);
    });
  }
  return meta;
}

const mask = (value: string): string => `****${value.replace(/\D/g, "").slice(-4)}`;

type Cell = (header: string) => string;
type Outcome = { kind: "row"; row: StatementRow } | { kind: "skip"; issue: RowIssue } | { kind: "opening"; balance: number | null };

function readRows(records: readonly string[][], headerIndex: number, mapping: ColumnMapping, meta: Metadata): Parsed {
  const headers = records[headerIndex] ?? [];
  const columns = new Map<string, number>();
  headers.forEach((h, i) => {
    if (!columns.has(normalizeHeader(h))) columns.set(normalizeHeader(h), i);
  });

  const rows: StatementRow[] = [];
  const issues: RowIssue[] = [];
  let opening = meta.opening;
  records.forEach((record, index) => {
    if (index <= headerIndex || !record.some(Boolean)) return;
    const cell: Cell = (header) => (header ? (record[columns.get(normalizeHeader(header)) ?? -1] ?? "") : "");
    const outcome = readRow(cell, mapping, index + 1);
    if (outcome.kind === "row") {
      const sourceAccount = outcome.row.sourceAccount || meta.account || meta.bankName || "Uploaded statement";
      const raw = Object.fromEntries(headers.map((h, i) => [h || `Column ${String(i + 1)}`, record[i] ?? ""]));
      rows.push({ ...outcome.row, sourceAccount, raw, ...(meta.bankName ? { sourceBank: meta.bankName } : {}) });
    } else if (outcome.kind === "skip") {
      issues.push(outcome.issue);
    } else {
      opening = outcome.balance ?? opening;
      issues.push({ row: index + 1, message: "Non-transaction row", error: false });
    }
  });
  return { rows, issues, checks: reconcile(rows, meta, mapping.balance ? opening : null) };
}

const BALANCE_LINE = /^(balancebf|openingbalance|closingbalance)$/;
const skip = (row: number, message: string, error: boolean): Outcome => ({ kind: "skip", issue: { row, message, error } });

/** One record → a statement row, an opening/closing balance line, or a reason to skip it. */
function readRow(cell: Cell, mapping: ColumnMapping, row: number): Outcome {
  const description = cell(mapping.description);
  if (BALANCE_LINE.test(normalizeHeader(description))) {
    return { kind: "opening", balance: /closing/i.test(description) ? null : parseAmount(cell(mapping.balance)) };
  }
  const date = parseDate(cell(mapping.date), mapping.monthFirst);
  if (!date) return skip(row, ...undated(cell, mapping));
  const amounts = readAmounts(cell, mapping);
  if (!description || !amounts) return skip(row, description ? "Amount must be a number" : "Description is required", true);
  if (amounts.debit === 0 && amounts.credit === 0) return skip(row, "No debit or credit amount", false);
  return { kind: "row", row: statementRow(cell, mapping, { date, description, ...amounts, rowNumber: row }) };
}

/** Totals, disclaimers and letterhead carry no date and no amount; a garbled date beside numbers is a real problem. */
function undated(cell: Cell, mapping: ColumnMapping): [message: string, error: boolean] {
  const rawDate = cell(mapping.date);
  return rawDate !== "" && /\d/.test(rawDate + amountText(cell, mapping)) ? ["Date could not be parsed", true] : ["Non-transaction row", false];
}

function statementRow(cell: Cell, mapping: ColumnMapping, base: Pick<StatementRow, "date" | "description" | "debit" | "credit" | "rowNumber">): StatementRow {
  const reference = cell(mapping.reference);
  return {
    ...base,
    balance: parseAmount(cell(mapping.balance)) ?? 0,
    counterparty: cell(mapping.counterparty) || "Unknown",
    sourceAccount: cell(mapping.sourceAccount),
    ...(reference ? { reference } : {}),
    raw: {}
  };
}

const amountText = (cell: Cell, m: ColumnMapping): string => amountColumns(m.amount).map(cell).join("");

function readAmounts(cell: Cell, m: ColumnMapping): { debit: number; credit: number } | null {
  if (m.amount.kind === "signed") {
    const value = parseAmount(cell(m.amount.column));
    return value === null ? null : { debit: Math.max(0, -value), credit: Math.max(0, value) };
  }
  const [out, inflow] = [parseAmount(cell(m.amount.out)), parseAmount(cell(m.amount.in))];
  return out === null || inflow === null ? null : { debit: Math.abs(out), credit: Math.abs(inflow) };
}

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 0.05;
const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** Compares row totals with the bank's declared totals, and walks the running balance. */
function reconcile(rows: readonly StatementRow[], meta: Metadata, opening: number | null): string[] {
  const checks: string[] = [];
  if (meta.declaredDebit !== null || meta.declaredCredit !== null) {
    const debit = rows.reduce((sum, r) => sum + r.debit, 0);
    const credit = rows.reduce((sum, r) => sum + r.credit, 0);
    const matched = near(meta.declaredDebit ?? debit, debit) && near(meta.declaredCredit ?? credit, credit);
    checks.push(matched ? "totals matched" : "totals need review");
  }
  if (opening !== null && rows.length > 0) {
    let balance = opening;
    const breaks = rows.filter((r) => {
      const ok = near(balance + r.credit - r.debit, r.balance);
      balance = r.balance;
      return !ok;
    });
    checks.push(breaks.length === 0 ? "balance check passed" : "balance check needs review");
  }
  return checks;
}

/** "₦1,200.50", "(500)", "-500", "NGN 3,000" → number; "" → 0; anything else → null. */
export function parseAmount(value: string): number | null {
  const negative = value.startsWith("-") || /^\(.*\)$/.test(value);
  const cleaned = value.replace(/[\s,₦()]/g, "").replace(/^-/, "").replace(/^(NGN|N)(?=[\d.])/i, "");
  const amount = cleaned === "" ? 0 : Number(cleaned);
  if (!Number.isFinite(amount)) return null;
  return round2(negative ? -amount : amount);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function dateParts(value: string, monthFirst: boolean): [number, number, number] | null {
  const named = /^(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s-](\d{4})$/i.exec(value);
  if (named) return [Number(named[3]), MONTHS.indexOf(named[2]?.toLowerCase() ?? "") + 1, Number(named[1])];
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(value);
  if (iso) return [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s.*)?$/.exec(value);
  if (!dmy) return null;
  const [first, second] = [Number(dmy[1]), Number(dmy[2])];
  return monthFirst ? [Number(dmy[3]), first, second] : [Number(dmy[3]), second, first];
}

/** ISO, DD/MM/YYYY (or MM/DD/YYYY), DD-MM-YYYY and "5 Jan 2026" → ISO date, or null if not a real date. */
export function parseDate(value: string, monthFirst = false): string | null {
  const parts = dateParts(value, monthFirst);
  if (!parts) return null;
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  const valid = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return valid ? date.toISOString().slice(0, 10) : null;
}

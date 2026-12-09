import { readFileSync } from "node:fs";
import { join } from "node:path";
import { classify } from "@/domain/classify";
import { previewCsv, toTransactions } from "@/domain/import/csv";
import type { Profile, StatementRow, Transaction } from "@/domain/model";
import { runReview } from "@/domain/rules";

export const SAMPLE_PROFILE: Profile = {
  legalName: "Adeleye Operations Limited",
  rcNumber: "RC-2048123",
  taxId: "TIN-01234567",
  state: "Lagos",
  industry: "Technology services",
  turnoverBand: "NGN_300M_1B",
  fixedAssetsUnder250m: false,
  vatRegistered: true,
  hasEmployees: true
};

export const readCsv = (...path: string[]): string => readFileSync(join(process.cwd(), ...path), "utf8");

export function rowsOf(csv: string): StatementRow[] {
  const preview = previewCsv(csv);
  if (preview.status !== "ready") throw new Error(`Expected a readable CSV, got ${preview.status}`);
  return preview.parsed.rows;
}

export function reviewedSeed() {
  const transactions = toTransactions(rowsOf(readCsv("seed", "sample-statement.csv")), "seed");
  return { transactions, flags: runReview(transactions, SAMPLE_PROFILE) };
}

/** A classified transaction; positive amounts are money in, negative money out. */
export function txn(id: string, description: string, amount: number, overrides: Partial<Transaction> = {}): Transaction {
  const [debit, credit] = amount < 0 ? [-amount, 0] : [0, amount];
  return {
    id,
    importId: "import-1",
    date: "2026-02-10",
    description,
    counterparty: "Unknown",
    debit,
    credit,
    balance: 0,
    sourceAccount: "GTB-001",
    rowNumber: 2,
    raw: {},
    ...classify({ description, counterparty: "Unknown", debit, credit }),
    reviewedByUser: false,
    evidence: "none",
    ...overrides
  };
}

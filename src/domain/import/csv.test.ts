import { describe, expect, it } from "vitest";
import { EMPTY_MAPPING, fingerprint, NEEDS_MAPPING, parseAmount, parseDate, previewCsv, toTransactions } from "@/domain/import/csv";
import { readCsv, rowsOf } from "@/domain/test-fixtures";

const fixture = (name: string) => readCsv("src", "domain", "import", "fixtures", name);

function ready(...args: Parameters<typeof previewCsv>) {
  const preview = previewCsv(...args);
  if (preview.status !== "ready") throw new Error(`Expected ready, got ${preview.status}`);
  return preview;
}

describe("previewCsv", () => {
  it("keeps the seed statement importable", () => {
    const { parsed } = ready(readCsv("seed", "sample-statement.csv"));

    expect(parsed.issues).toHaveLength(0);
    expect(parsed.rows).toHaveLength(11);
    expect(parsed.rows[0]).toMatchObject({
      date: "2026-01-03",
      description: "CUSTOMER PAYMENT INV-1001",
      credit: 12000000,
      debit: 0,
      sourceAccount: "GTB-001",
      rowNumber: 2
    });
    expect(parsed.rows[10]?.debit).toBe(1000000);
  });

  it("reads a bank letterhead statement and reconciles totals and balances", () => {
    const { mapping, parsed } = ready(fixture("providus-statement.csv"));

    expect(mapping).toMatchObject({
      date: "Transaction Date",
      description: "Transaction Details",
      amount: { kind: "split", out: "Debit Amount", in: "Credit Amount" },
      balance: "Current Balance",
      reference: "DOC-NUM"
    });
    expect(parsed.rows).toHaveLength(399);
    expect(parsed.checks).toEqual(["totals matched", "balance check passed"]);
    expect(parsed.rows[0]).toMatchObject({
      date: "2026-04-02",
      debit: 285291.89,
      credit: 0,
      balance: 1003194.38,
      sourceAccount: "****2534",
      sourceBank: "PROVIDUS BANK",
      rowNumber: 20,
      reference: "DOC-0001"
    });
    expect(parsed.rows[0]?.raw).toMatchObject({ "Debit Amount": "285,291.89", "Current Balance": "1,003,194.38" });
    expect(parsed.issues.map((issue) => [issue.message, issue.error])).toEqual([
      ["Non-transaction row", false],
      ["Non-transaction row", false],
      ["Non-transaction row", false],
      ["Non-transaction row", false]
    ]);
  });

  it("flags a statement whose totals don't match the declared totals", () => {
    const csv = fixture("providus-statement.csv").replace("SANITIZED DEBIT TRANSACTION 399,03/06/2026,\"74,038.32\"", "SANITIZED DEBIT TRANSACTION 399,03/06/2026,\"74,000.00\"");

    expect(ready(csv).parsed.checks).toEqual(["totals need review", "balance check needs review"]);
  });

  it("reads a single signed amount column by sign", () => {
    const { mapping, parsed } = ready(fixture("signed-amount.csv"));

    expect(mapping.amount).toEqual({ kind: "signed", column: "Amount" });
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]).toMatchObject({ credit: 2500, debit: 0, reference: "R-001" });
    expect(parsed.rows[1]).toMatchObject({ debit: 750.25, credit: 0 });
  });

  it("reads money-in/money-out columns", () => {
    const { mapping, parsed } = ready(fixture("money-in-out.csv"));

    expect(mapping.amount).toEqual({ kind: "split", out: "Money Out", in: "Money In" });
    expect(parsed.rows[0]).toMatchObject({ credit: 5000, debit: 0, counterparty: "Customer A" });
    expect(parsed.rows[1]).toMatchObject({ debit: 1500, credit: 0 });
  });

  it("asks for a mapping instead of dead-ending, then imports with it", () => {
    const csv = fixture("ambiguous-mapping.csv");
    const preview = previewCsv(csv);

    expect(preview).toMatchObject({ status: "needs_mapping", message: NEEDS_MAPPING, headers: ["Posted", "Details", "Value"] });

    const mapping = { ...EMPTY_MAPPING, date: "Posted", description: "Details", amount: { kind: "signed" as const, column: "Value" } };
    const { parsed } = ready(csv, [], mapping);
    expect(parsed.issues).toHaveLength(0);
    expect(parsed.rows.map((r) => [r.date, r.debit, r.credit])).toEqual([
      ["2026-05-01", 0, 5000],
      ["2026-05-02", 1500, 0]
    ]);
  });

  it("asks again when a confirmed mapping reads nothing", () => {
    const mapping = { ...EMPTY_MAPPING, date: "Details", description: "Posted", amount: { kind: "signed" as const, column: "Value" } };

    expect(previewCsv(fixture("ambiguous-mapping.csv"), [], mapping).status).toBe("needs_mapping");
  });

  it("reuses a saved mapping for the same header layout", () => {
    const csv = fixture("ambiguous-mapping.csv");
    const mapping = { ...EMPTY_MAPPING, date: "Posted", description: "Details", amount: { kind: "signed" as const, column: "Value" } };
    const saved = [{ fingerprint: fingerprint(["Posted", "Details", "Value"]), mapping }];

    expect(ready(csv, saved).parsed.rows).toHaveLength(2);
    expect(fingerprint(["Posted", "Details", "Value"])).toBe(fingerprint([" posted", "DETAILS", "value"]));
  });

  it("reads the first matching column when normalized headers collide", () => {
    const csv = ["Posted,Details,DEBIT,Credit,debit ,Balance", "01/05/2026,CUSTOMER RECEIPT,,5000,111111,5000", "02/05/2026,SUPPLIER PAYMENT,2500,,999999,2500"].join("\n");
    const mapping = { ...EMPTY_MAPPING, date: "Posted", description: "Details", amount: { kind: "split" as const, out: "Debit", in: "Credit" } };

    expect(ready(csv, [], mapping).parsed.rows.map((r) => [r.debit, r.credit])).toEqual([
      [0, 5000],
      [2500, 0]
    ]);
  });

  it("reports unreadable rows without failing the whole file", () => {
    const csv = ["Date,Narration,Debit,Credit,Running Balance", "2026-05-01,CUSTOMER RECEIPT,,1000,1000", "not-a-date,BAD ROW,,500,1500", "2026-05-03,OFFICE RENT,200,,1300", "2026-05-04,EMPTY ROW,,,1300"].join("\n");
    const { parsed } = ready(csv);

    expect(parsed.rows).toHaveLength(2);
    expect(parsed.issues).toEqual([
      { row: 3, message: "Date could not be parsed", error: true },
      { row: 5, message: "No debit or credit amount", error: false }
    ]);
  });

  it("keeps quoted fields with commas", () => {
    const csv = ["date,description,counterparty,debit,credit,balance,sourceAccount", "2026-02-01,\"CUSTOMER PAYMENT, INV-2001\",Customer C,,15000000,15000000,GTB-002", "2026-02-02,OFFICE RENT FEBRUARY,Landlord Ltd,\"1,250,000\",,13750000,GTB-002"].join("\n");
    const rows = rowsOf(csv);

    expect(rows[0]?.description).toBe("CUSTOMER PAYMENT, INV-2001");
    expect(rows[1]).toMatchObject({ debit: 1250000, credit: 0, balance: 13750000 });
  });

  it("fails an empty file", () => {
    expect(previewCsv("\n\n").status).toBe("failed");
  });
});

describe("parseAmount", () => {
  it.each([
    [" ₦2,500.50 ", 2500.5],
    ["(NGN 1,200.25)", -1200.25],
    ["N 300.00", 300],
    ["-1,500.00", -1500],
    ["", 0],
    ["abc", null]
  ])("%j → %j", (input, expected) => {
    expect(parseAmount(input.trim())).toBe(expected);
  });
});

describe("parseDate", () => {
  it.each([
    ["2026-05-01", false, "2026-05-01"],
    ["01/05/2026", false, "2026-05-01"],
    ["01/05/2026", true, "2026-01-05"],
    ["03-06-2026", false, "2026-06-03"],
    ["5 Jan 2026", false, "2026-01-05"],
    ["02/04/2026 10:22:01", false, "2026-04-02"],
    ["31/02/2026", false, null],
    ["not-a-date", false, null]
  ])("%s (month first: %s) → %s", (input, monthFirst, expected) => {
    expect(parseDate(input, monthFirst)).toBe(expected);
  });
});

describe("toTransactions", () => {
  it("tags each row with its import, a namespaced id, a category and no evidence yet", () => {
    const [transaction] = toTransactions(rowsOf(readCsv("seed", "sample-statement.csv")), "import-123");

    expect(transaction).toMatchObject({
      id: "import-123-txn-001",
      importId: "import-123",
      category: "revenue",
      reviewedByUser: false,
      evidence: "none"
    });
  });
});

import { describe, expect, it } from "vitest";
import { classify, narrationSignature, similarUnreviewedIds } from "@/domain/classify";
import { reviewedSeed, txn } from "@/domain/test-fixtures";

describe("classify", () => {
  it("classifies the seed statement", () => {
    expect(reviewedSeed().transactions.map((t) => t.category)).toEqual([
      "revenue",
      "director_funding",
      "revenue",
      "operating_expense",
      "operating_expense",
      "payroll",
      "revenue",
      "capital_asset",
      "reversal",
      "reversal",
      "owner_drawings"
    ]);
  });

  it.each([
    ["PARENT COMPANY SETTLEMENT", -5000, "uncategorized", 0.45],
    ["CURRENT ACCOUNT MAINTENANCE FEE", -5000, "operating_expense", 0.9],
    ["TRANSFER TO PAYEE JOHN DOE", -250000, "uncategorized", 0.45],
    ["CITIBANK TRANSFER TO ESCROW", -12000, "uncategorized", 0.45],
    ["OFFICE RENT JANUARY", -500000, "operating_expense", 0.86],
    ["GENERATORS FOR SITE", -900000, "capital_asset", 0.91],
    ["CUSTOMER PAYMENT INV-1001", 100000, "revenue", 0.92],
    ["VALUE ADDED TAX FROM CORPORATE BRANCH", -1761.34, "operating_expense", 0.9],
    ["FIRS VAT REMITTANCE MAY 2026", -500000, "tax_payment", 0.88],
    ["NIP TRANSFER COMMISSION 290025 TO GUARANTY TRUST BANK PLC", -50, "operating_expense", 0.9],
    ["STAMP DUTY", -50, "operating_expense", 0.9],
    ["VAT ON NIP TRANSFER FEE", -3.75, "operating_expense", 0.9],
    ["POINT OF SALE PURCHASE WEB GODADDY", -42402, "operating_expense", 0.7],
    ["HOST AFRICA WEB HOSTING", -85000, "operating_expense", 0.75],
    ["TECHNICAL FEE FEBRUARY", -750000, "operating_expense", 0.8],
    ["PSC FEE", -4, "operating_expense", 0.6],
    ["PSC FEE", -1001, "uncategorized", 0.45],
    ["INWARD TRANSFER FROM SKYPAY", 23575000, "revenue", 0.55],
    ["OUTWARD TRANSFER", -500000, "uncategorized", 0.45]
  ] as const)("%s (%d) → %s", (description, amount, category, confidence) => {
    expect(classify({ description, counterparty: "Unknown", debit: Math.max(0, -amount), credit: Math.max(0, amount) })).toEqual({ category, confidence });
  });
});

describe("narrationSignature", () => {
  const signature = (description: string) => narrationSignature({ description, counterparty: "Unknown" });

  it("groups the same payment shape across references and dates", () => {
    expect(signature("NIP TRANSFER COMMISSION 290025 TO GTB | OKEKE NNAMDI /000023260406104221")).toBe(
      signature("NIP TRANSFER COMMISSION 1512228 TO GTB | OKEKE NNAMDI /000023260410205638")
    );
  });

  it("keeps different payees apart", () => {
    expect(signature("OUTWARD TRANSFER (N) 1 TO ACCESS | NNAMDI OKEKE")).not.toBe(signature("OUTWARD TRANSFER (N) 2 TO ACCESS | LANDLORD LTD"));
  });
});

describe("similarUnreviewedIds", () => {
  const a = txn("a", "OUTWARD TRANSFER (N) 111 TO ACCESS BANK | OKEKE NNAMDI /0001", -500000);
  const b = txn("b", "OUTWARD TRANSFER (N) 222 TO ACCESS BANK | OKEKE NNAMDI /0002", -500000);
  const reviewed = txn("c", "OUTWARD TRANSFER (N) 333 TO ACCESS BANK | OKEKE NNAMDI /0003", -500000, { reviewedByUser: true });
  const otherPayee = txn("d", "OUTWARD TRANSFER (N) 444 TO ACCESS BANK | SOMEONE ELSE /0004", -500000);
  const credit = txn("e", "OUTWARD TRANSFER (N) 555 TO ACCESS BANK | OKEKE NNAMDI /0005", 500000);

  it("matches only unreviewed same-side rows with the same signature", () => {
    expect(similarUnreviewedIds({ ...a, category: "payroll" }, [a, b, reviewed, otherPayee, credit])).toEqual(["b"]);
  });

  it("skips rows that already have the new category", () => {
    expect(similarUnreviewedIds({ ...a, category: "payroll" }, [a, { ...b, category: "payroll" }])).toEqual([]);
  });
});

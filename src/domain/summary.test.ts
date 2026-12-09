import { describe, expect, it } from "vitest";
import { buildTaxPack, statements, taxPosition, totals } from "@/domain/summary";
import { reviewedSeed, SAMPLE_PROFILE, txn } from "@/domain/test-fixtures";

describe("tax position", () => {
  it("computes the seed statement totals and tax", () => {
    const { transactions } = reviewedSeed();

    expect(totals(transactions)).toEqual({ revenue: 24_700_000, operatingExpenses: 3_350_000, payroll: 4_200_000, capitalAssets: 2_800_000 });
    expect(taxPosition(transactions, SAMPLE_PROFILE)).toMatchObject({
      taxableProfit: 17_150_000,
      cit: 5_145_000,
      levy: 686_000,
      whtCredits: 500_000,
      net: 5_331_000
    });
  });

  const simple = [txn("in", "CUSTOMER PAYMENT INV-1", 10_000_000), txn("out", "OFFICE RENT", -2_000_000)];
  const small = { ...SAMPLE_PROFILE, turnoverBand: "NGN_25M_100M", fixedAssetsUnder250m: true } as const;

  it("charges 30% CIT and the 4% levy at standard rates", () => {
    expect(taxPosition(simple, SAMPLE_PROFILE)).toMatchObject({ small: false, taxableProfit: 8_000_000, cit: 2_400_000, levy: 320_000, net: 2_720_000 });
  });

  it("charges nothing for a small company", () => {
    expect(taxPosition(simple, small)).toMatchObject({ small: true, cit: 0, levy: 0, net: 0 });
  });

  it("uses standard rates until fixed assets are confirmed", () => {
    const transactions = [txn("in", "CUSTOMER PAYMENT INV-1", 10_000_000)];

    expect(taxPosition(transactions, { ...small, fixedAssetsUnder250m: false })).toMatchObject({ cit: 3_000_000, levy: 400_000 });
  });

  it("lets WHT credits push a small company's net below zero", () => {
    expect(taxPosition([txn("w", "WHT DEDUCTED CUSTOMER PAYMENT", 9_500_000)], small)).toMatchObject({ whtCredits: 500_000, net: -500_000 });
  });
});

describe("statements", () => {
  it("groups by import with counts, accounts and date range in import order", () => {
    const transactions = [
      txn("1", "A", 100, { importId: "gtb", date: "2026-04-30" }),
      txn("2", "B", 100, { importId: "gtb", date: "2026-01-01", sourceAccount: "GTB-002" }),
      txn("3", "C", 50, { importId: "zenith", date: "2026-02-10", sourceAccount: "ZEN-009" })
    ];

    expect(statements(transactions)).toEqual([
      { importId: "gtb", count: 2, sourceAccounts: ["GTB-001", "GTB-002"], startDate: "2026-01-01", endDate: "2026-04-30" },
      { importId: "zenith", count: 1, sourceAccounts: ["ZEN-009"], startDate: "2026-02-10", endDate: "2026-02-10" }
    ]);
    expect(statements([])).toEqual([]);
  });
});

describe("buildTaxPack", () => {
  it("spells out every flag and derives the period from the data", () => {
    const { transactions, flags } = reviewedSeed();
    const pack = buildTaxPack(SAMPLE_PROFILE, transactions, flags);

    expect(pack.period.start).toBe("2026-01-03");
    expect(pack.period.end >= pack.period.start).toBe(true);
    expect(pack.flags.every((f) => f.title && f.why && typeof f.open === "boolean")).toBe(true);
    expect(pack.taxPosition.net).toBe(5_331_000);
  });
});

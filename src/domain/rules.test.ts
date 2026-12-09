import { describe, expect, it } from "vitest";
import type { Flag } from "@/domain/model";
import { decide, isFlagOpen, markStale, RULES, runReview } from "@/domain/rules";
import { reviewedSeed, SAMPLE_PROFILE, txn } from "@/domain/test-fixtures";

describe("runReview", () => {
  it("raises the expected rules on the seed statement", () => {
    const ruleIds = new Set(reviewedSeed().flags.map((f) => f.ruleId));

    expect([...ruleIds]).toEqual(expect.arrayContaining(["WHT_CREDIT", "PAYE_RISK", "STANDARD_COMPANY"]));
    expect(ruleIds.has("SMALL_COMPANY")).toBe(false);
  });

  it("gives every flag a pending decision, a unique id and a rule that explains it", () => {
    const { flags } = reviewedSeed();

    expect(new Set(flags.map((f) => f.id)).size).toBe(flags.length);
    expect(flags.every((f) => f.decision === "pending" && RULES[f.ruleId].title !== "")).toBe(true);
  });

  it("values WHT credits at the 5% gross-up", () => {
    const flags = runReview([txn("w", "WHT DEDUCTED CUSTOMER PAYMENT", 9_500_000)], SAMPLE_PROFILE);

    expect(flags.find((f) => f.ruleId === "WHT_CREDIT")?.impact).toBe(500_000);
  });

  it("pairs bounced transfers, each credit at most once, earliest first", () => {
    const flags = runReview(
      [
        txn("debit-regular", "Regular debit", -1000, { category: "operating_expense" }),
        txn("credit-regular", "Regular credit", 1000, { category: "revenue" }),
        txn("credit-reversal", "Reversal credit", 1000, { category: "reversal" }),
        txn("debit-reversal", "Reversal debit", -1000, { category: "reversal" })
      ],
      SAMPLE_PROFILE
    );

    expect(flags.filter((f) => f.ruleId === "DUPLICATE_REVERSAL").map((f) => f.transactionIds)).toEqual([
      ["debit-regular", "credit-reversal"],
      ["debit-reversal", "credit-regular"]
    ]);
  });

  it("suggests the small-company rate for small turnover bands", () => {
    const flags = runReview([], { ...SAMPLE_PROFILE, turnoverBand: "NGN_25M_100M" });

    expect(flags.map((f) => f.ruleId)).toEqual(["SMALL_COMPANY"]);
  });
});

describe("isFlagOpen", () => {
  const row = txn("r", "MYSTERY PAYMENT", -2_000_000);
  const flag = (ruleId: Flag["ruleId"], transactionIds = ["r"]): Flag => ({ id: "f", ruleId, transactionIds, impact: 0, confidence: 0.9, decision: "pending" });
  const open = (f: Flag, t = row) => isFlagOpen(f, new Map([[t.id, t]]));

  it("closes once decided", () => {
    expect(open({ ...flag("MISSING_EVIDENCE"), decision: "accepted" })).toBe(false);
  });

  it("closes an uncategorized flag once the row has a category", () => {
    expect(open(flag("UNCATEGORIZED_EXPENSE"))).toBe(true);
    expect(open(flag("UNCATEGORIZED_EXPENSE"), { ...row, category: "payroll" })).toBe(false);
  });

  it("closes other row flags once evidence is settled", () => {
    expect(open(flag("MISSING_EVIDENCE"), { ...row, evidence: "uploaded" })).toBe(false);
    expect(open(flag("MISSING_EVIDENCE"), { ...row, category: "payroll" })).toBe(true);
  });

  it("keeps profile flags open until decided", () => {
    expect(open(flag("STANDARD_COMPANY", []))).toBe(true);
  });
});

describe("review state", () => {
  const flags = reviewedSeed().flags;

  it("keeps decisions when it goes stale", () => {
    const decided = decide({ kind: "current", flags }, flags[0]!.id, "accepted");
    const stale = markStale(decided);

    expect(stale.kind).toBe("stale");
    expect(stale.kind !== "not_run" && stale.flags[0]?.decision).toBe("accepted");
  });

  it("ignores decisions before a review has run", () => {
    expect(decide({ kind: "not_run" }, "x", "accepted")).toEqual({ kind: "not_run" });
  });
});

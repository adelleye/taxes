import { hasKeyword } from "@/domain/classify";
import {
  RULE_IDS,
  type Category,
  type Decision,
  type Evidence,
  type Flag,
  type Profile,
  type ReviewState,
  type RuleId,
  type Severity,
  type Transaction,
  type TurnoverBand
} from "@/domain/model";

interface Hit {
  transactions: readonly Transaction[];
  /** The amount the rule's impact is a share of. */
  base: number;
  confidence: number;
}

interface Rule {
  severity: Severity;
  title: string;
  why: string;
  evidence: readonly string[];
  impactBasis: string;
  impact: (base: number) => number;
  find: (transactions: readonly Transaction[], profile: Profile) => Hit[];
}

/** Material expenses without paperwork block the pack. Shared by the rule, the table and export. */
export const needsEvidence = (t: Transaction): boolean =>
  t.debit >= 1_000_000 && ["operating_expense", "payroll", "capital_asset"].includes(t.category) && t.evidence === "none";

export const isWhtCredit = (t: Transaction): boolean =>
  t.credit > 0 && hasKeyword(t.description.toUpperCase(), ["WHT", "WITHHOLDING"]);

/** Gross receipt grossed up from the 5% services WHT rate (2024 Withholding Regulations). */
export const whtCredit = (net: number): number => Math.round((net / 0.95) * 0.05);

const share = (rate: number) => (base: number) => Math.round(base * rate);
const noImpact = () => 0;
const has = (categories: readonly Category[]) => (t: Transaction) => categories.includes(t.category);

/** One hit per matching row, as long as money moved on that side. */
const perRow =
  (side: "debit" | "credit", test: (t: Transaction) => boolean) =>
  (transactions: readonly Transaction[]): Hit[] =>
    transactions
      .filter((t) => t[side] > 0 && test(t))
      .map((t) => ({ transactions: [t], base: t[side], confidence: Math.max(0.7, t.confidence) }));

const withoutEvidence =
  (allowed: readonly Evidence[], minimum: number, categories: readonly Category[]) => (t: Transaction) =>
    has(categories)(t) && t.debit >= minimum && !allowed.includes(t.evidence);

const forBands =
  (bands: readonly TurnoverBand[]) =>
  (_: readonly Transaction[], profile: Profile): Hit[] =>
    bands.includes(profile.turnoverBand) ? [{ transactions: [], base: 0, confidence: 0.98 }] : [];

/**
 * Equal money out and back in on the same day, where one side is a reversal:
 * a bounced transfer. Each credit pairs at most once, earliest first.
 */
function bouncedTransfers(transactions: readonly Transaction[]): Hit[] {
  const used = new Set<string>();
  const key = (date: string, amount: number) => `${date}|${amount}`;
  const credits = new Map<string, Transaction[]>();
  for (const t of transactions) {
    if (t.credit > 0) credits.set(key(t.date, t.credit), [...(credits.get(key(t.date, t.credit)) ?? []), t]);
  }
  return transactions
    .filter((t) => t.debit > 0)
    .flatMap((debit) => {
      const credit = credits
        .get(key(debit.date, debit.debit))
        ?.find((c) => !used.has(c.id) && (debit.category === "reversal" || c.category === "reversal"));
      if (!credit) return [];
      used.add(credit.id);
      return [{ transactions: [debit, credit], base: debit.debit, confidence: 0.88 }];
    });
}

export const RULES: Record<RuleId, Rule> = {
  NON_REVENUE_INFLOWS: {
    severity: "suggestion",
    title: "Money in that might not be sales",
    why: "This money in looks like the director funding the business, a loan, or a returned transfer — not a customer paying you. If that's right, it should not be taxed as revenue, which lowers your bill.",
    evidence: ["confirmation of source", "loan/agreement note if loan", "director/shareholder funding note if capital"],
    impactBasis: "Non-sales inflows (director funding, loans, refunds) are not taxable revenue. Confirming them keeps your taxable profit honest — and lower.",
    impact: noImpact,
    find: perRow("credit", has(["director_funding", "reversal"]))
  },
  UNCATEGORIZED_EXPENSE: {
    severity: "error",
    title: "We can't tell what this payment was for",
    why: "Money went out and nothing tells us what for. Pick a category: if it's a real business cost it reduces your taxable profit, but while it stays unknown it cannot be deducted.",
    evidence: ["expense description", "supplier invoice or receipt", "business purpose note"],
    impactBasis: "Categorizing this as a genuine business cost is worth up to ~30% of the amount in tax saved. Unexplained payments save nothing.",
    impact: share(0.3),
    find: perRow("debit", has(["uncategorized"]))
  },
  WHT_CREDIT: {
    severity: "suggestion",
    title: "Tax was already deducted from this payment",
    why: "Your customer held back withholding tax from this payment and sent it to the tax office in your name. That money counts against your own tax bill — but only if you collect the credit note and claim it.",
    evidence: ["invoice", "payment advice", "WHT credit note/certificate"],
    impactBasis: "Assumes the 5% rate for services to Nigerian companies (2024 Withholding Regulations; goods are 2%). Unclaimed WHT is tax paid twice.",
    impact: whtCredit,
    find: perRow("credit", isWhtCredit)
  },
  VAT_INPUT: {
    severity: "warning",
    title: "VAT you may be able to claim back",
    why: "This purchase likely included 7.5% VAT. With a valid VAT invoice you can recover that money — and since 2026 the law lets you claim it on services and equipment, not just goods.",
    evidence: ["valid VAT invoice with supplier tax ID, VAT amount, date, invoice number"],
    impactBasis: "Estimate extracts the 7.5% VAT share from the gross amount. The Nigeria Tax Act 2025 widened input-VAT recovery to services and fixed assets — recoverable cash that didn't exist before 2026.",
    impact: (gross) => Math.round((gross * 0.075) / 1.075),
    find: perRow("debit", withoutEvidence(["available", "uploaded"], 10_000, ["operating_expense", "capital_asset"]))
  },
  CAPITAL_ASSET: {
    severity: "warning",
    title: "Equipment purchase — claim capital allowances",
    why: "This looks like equipment you'll use for years (laptop, generator, vehicle, machinery). You don't deduct it all at once — you claim capital allowances every year, and over time that's worth about a third of the price back in tax.",
    evidence: [
      "VAT-inclusive purchase invoice (VAT charged and paid is a statutory condition for capital allowances under the NTA 2025)",
      "business-use confirmation",
      "asset register entry"
    ],
    impactBasis: "Capital allowances under the NTA 2025 First Schedule write the asset off at 10–25% of cost per year (1% held back until disposal). Fully claimed, that's ~34% of the cost saved in CIT plus Development Levy over the asset's life.",
    impact: share(0.34),
    find: perRow("debit", has(["capital_asset"]))
  },
  PAYE_RISK: {
    severity: "warning",
    title: "Salary payments need PAYE records",
    why: "These look like salary payments. Keep the payroll schedule and PAYE remittance receipts — they prove the deduction that lowers your profit, and they keep you clear of payroll penalties.",
    evidence: ["payroll schedule", "PAYE remittance evidence", "employee list"],
    impactBasis: "Payroll is fully deductible, but only PAYE records prove it if the tax office asks.",
    impact: noImpact,
    find: perRow("debit", has(["payroll"]))
  },
  MISSING_EVIDENCE: {
    severity: "error",
    title: "Big expense with no receipt",
    why: "Over ₦1m went out with no invoice or receipt attached. Without evidence the tax office can refuse the deduction — and your tax goes up by roughly a third of this amount.",
    evidence: ["supplier invoice, payroll schedule, or other primary evidence", "business purpose note"],
    impactBasis: "The deduction this expense earns is only as safe as the paperwork behind it.",
    impact: share(0.3),
    find: perRow("debit", needsEvidence)
  },
  DUPLICATE_REVERSAL: {
    severity: "warning",
    title: "Looks like a failed transfer and its refund",
    why: "Equal money out and money in on the same day usually means a transfer failed and bounced back. It isn't income and it isn't a cost — it should sit outside your totals.",
    evidence: ["bank narration trail", "operator note confirming reversal treatment"],
    impactBasis: "Counting a bounced transfer as revenue would tax you on money you never earned.",
    impact: noImpact,
    find: bouncedTransfers
  },
  STANDARD_COMPANY: {
    severity: "suggestion",
    title: "Your rates: 30% company tax + 4% levy",
    why: "Your turnover is above the ₦100m small-company line, so the standard rates apply: 30% company income tax plus the 4% Development Levy on profits. The way to pay less is to make sure every real cost, allowance and credit is captured here.",
    evidence: ["management accounts", "turnover schedule"],
    impactBasis: "The 4% Development Levy replaced the TET, IT, NASENI and Police Trust Fund levies. Groups at ₦50bn+ turnover (or in €750m+ multinational groups) also face a 15% minimum effective tax rate.",
    impact: noImpact,
    find: forBands(["NGN_100M_300M", "NGN_300M_1B", "NGN_1B_PLUS"])
  },
  SMALL_COMPANY: {
    severity: "suggestion",
    title: "You might qualify for 0% company tax",
    why: "Your turnover is at or below ₦100m. If your total fixed assets are also ₦250m or less, the law charges you 0% company income tax and no Development Levy — confirm the fixed-assets box in your company profile to apply it.",
    evidence: ["turnover schedule", "fixed asset register confirming total fixed assets ≤ ₦250m"],
    impactBasis: "Small companies (turnover ≤ ₦100m AND fixed assets ≤ ₦250m) pay 0% CIT, 0% CGT and no Development Levy under the Nigeria Tax Act 2025.",
    impact: noImpact,
    find: forBands(["NGN_0_25M", "NGN_25M_100M"])
  }
};

export function runReview(transactions: readonly Transaction[], profile: Profile): Flag[] {
  return RULE_IDS.flatMap((ruleId) =>
    RULES[ruleId].find(transactions, profile).map((hit, index) => ({
      id: `${ruleId}-${index + 1}`,
      ruleId,
      transactionIds: hit.transactions.map((t) => t.id),
      impact: RULES[ruleId].impact(hit.base),
      confidence: Math.round(hit.confidence * 100) / 100,
      decision: "pending" as const
    }))
  );
}

const SETTLED_EVIDENCE: readonly Evidence[] = ["available", "uploaded", "not_applicable"];

/**
 * Open until the user decides it, or the data that raised it is fixed: an
 * uncategorized-payment flag clears once its row has a category; any other
 * row flag clears once every row has evidence. Profile flags need a decision.
 */
export function isFlagOpen(flag: Flag, byId: ReadonlyMap<string, Transaction>): boolean {
  if (flag.decision !== "pending") return false;
  const rows = flag.transactionIds.map((id) => byId.get(id));
  const fixed = (t: Transaction | undefined) =>
    t !== undefined &&
    (flag.ruleId === "UNCATEGORIZED_EXPENSE" ? t.category !== "uncategorized" : SETTLED_EVIDENCE.includes(t.evidence));
  return rows.length === 0 || !rows.every(fixed);
}

export const flagsOf = (review: ReviewState): readonly Flag[] => (review.kind === "not_run" ? [] : review.flags);

/** Inputs changed after the run: keep the flags and their decisions, mark them out of date. */
export const markStale = (review: ReviewState): ReviewState =>
  review.kind === "current" ? { kind: "stale", flags: review.flags } : review;

export const decide = (review: ReviewState, flagId: string, decision: Decision): ReviewState =>
  review.kind === "not_run"
    ? review
    : { ...review, flags: review.flags.map((f) => (f.id === flagId ? { ...f, decision } : f)) };

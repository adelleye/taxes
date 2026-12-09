import { z } from "zod";

// One schema per concept; every type below is inferred from it, so the
// runtime check and the static type can't drift apart.

export const CATEGORIES = [
  "revenue",
  "director_funding",
  "operating_expense",
  "payroll",
  "capital_asset",
  "owner_drawings",
  "reversal",
  "tax_payment",
  "uncategorized"
] as const;
export const EVIDENCE = ["none", "available", "uploaded", "not_applicable"] as const;
export const TURNOVER_BANDS = ["NGN_0_25M", "NGN_25M_100M", "NGN_100M_300M", "NGN_300M_1B", "NGN_1B_PLUS"] as const;
export const SEVERITIES = ["error", "warning", "suggestion"] as const;
export const DECISIONS = ["pending", "accepted", "rejected"] as const;
export const RULE_IDS = [
  "NON_REVENUE_INFLOWS",
  "UNCATEGORIZED_EXPENSE",
  "WHT_CREDIT",
  "VAT_INPUT",
  "CAPITAL_ASSET",
  "PAYE_RISK",
  "MISSING_EVIDENCE",
  "DUPLICATE_REVERSAL",
  "STANDARD_COMPANY",
  "SMALL_COMPANY"
] as const;

export type Category = (typeof CATEGORIES)[number];
export type Evidence = (typeof EVIDENCE)[number];
export type TurnoverBand = (typeof TURNOVER_BANDS)[number];
export type Severity = (typeof SEVERITIES)[number];
export type Decision = (typeof DECISIONS)[number];
export type RuleId = (typeof RULE_IDS)[number];

export const ProfileSchema = z.object({
  legalName: z.string(),
  rcNumber: z.string(),
  taxId: z.string(),
  state: z.string(),
  industry: z.string(),
  turnoverBand: z.enum(TURNOVER_BANDS),
  /** NTA 2025 small-company test also needs fixed assets ≤ ₦250m; unconfirmed means standard rates. */
  fixedAssetsUnder250m: z.boolean(),
  vatRegistered: z.boolean(),
  hasEmployees: z.boolean()
});
export type Profile = z.infer<typeof ProfileSchema>;

export const StatementRowSchema = z.object({
  date: z.iso.date(),
  description: z.string().min(1),
  counterparty: z.string().min(1),
  debit: z.number().nonnegative(),
  credit: z.number().nonnegative(),
  balance: z.number(),
  sourceAccount: z.string().min(1),
  reference: z.string().optional(),
  sourceBank: z.string().optional(),
  rowNumber: z.number().int().positive(),
  /** The original CSV cells, kept for the accountant's audit trail. */
  raw: z.record(z.string(), z.string())
});
export type StatementRow = z.infer<typeof StatementRowSchema>;

export const TransactionSchema = StatementRowSchema.extend({
  id: z.string().min(1),
  importId: z.string().min(1),
  category: z.enum(CATEGORIES),
  confidence: z.number().min(0).max(1),
  reviewedByUser: z.boolean(),
  evidence: z.enum(EVIDENCE)
});
export type Transaction = z.infer<typeof TransactionSchema>;

/** A rule's finding. Title, explanation and evidence list live on the rule, not copied here. */
export const FlagSchema = z.object({
  id: z.string().min(1),
  ruleId: z.enum(RULE_IDS),
  transactionIds: z.array(z.string()),
  impact: z.number(),
  confidence: z.number().min(0).max(1),
  decision: z.enum(DECISIONS)
});
export type Flag = z.infer<typeof FlagSchema>;

/** Whether the review still matches the data it ran on. */
export const ReviewStateSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("not_run") }),
  z.object({ kind: z.literal("current"), flags: z.array(FlagSchema) }),
  z.object({ kind: z.literal("stale"), flags: z.array(FlagSchema) })
]);
export type ReviewState = z.infer<typeof ReviewStateSchema>;

export const WorkspaceSchema = z.object({
  profile: ProfileSchema,
  transactions: z.array(TransactionSchema).min(1),
  review: ReviewStateSchema
});
export type Workspace = z.infer<typeof WorkspaceSchema>;

export const EMPTY_PROFILE: Profile = {
  legalName: "",
  rcNumber: "",
  taxId: "",
  state: "",
  industry: "",
  turnoverBand: "NGN_300M_1B",
  fixedAssetsUnder250m: false,
  vatRegistered: false,
  hasEmployees: false
};

export const isProfileReady = (profile: Profile): boolean =>
  [profile.legalName, profile.rcNumber, profile.taxId].every((field) => field.trim() !== "");

export const CATEGORY_LABELS: Record<Category, string> = {
  revenue: "Revenue",
  director_funding: "Director funding",
  operating_expense: "Operating expense",
  payroll: "Payroll",
  capital_asset: "Capital asset",
  owner_drawings: "Owner drawings",
  reversal: "Reversal",
  tax_payment: "Tax payment",
  uncategorized: "Uncategorized"
};

/** Plain-language "when do I pick this?" for users without a finance background. */
export const CATEGORY_HINTS: Record<Category, string> = {
  revenue: "Money customers paid you for what you sell",
  director_funding: "The owner/director put their own money in — not sales, not taxed",
  operating_expense: "Day-to-day costs: rent, fees, software, contractors, fuel",
  payroll: "Salaries and pensions for your employees",
  capital_asset: "Things you'll use for years: laptops, vehicles, machines",
  owner_drawings: "The owner took money out for personal use — not a business cost",
  reversal: "A failed or returned transfer that came back",
  tax_payment: "Your own taxes paid to FIRS/LIRS (CIT, VAT, PAYE remittance)",
  uncategorized: "We couldn't tell what this is — please pick one"
};

export const EVIDENCE_LABELS: Record<Evidence, string> = {
  none: "No evidence",
  available: "Available",
  uploaded: "Uploaded",
  not_applicable: "Not applicable"
};

export const TURNOVER_LABELS: Record<TurnoverBand, string> = {
  NGN_0_25M: "NGN 0-25m",
  NGN_25M_100M: "NGN 25m-100m",
  NGN_100M_300M: "NGN 100m-300m",
  NGN_300M_1B: "NGN 300m-1b",
  NGN_1B_PLUS: "NGN 1b+"
};

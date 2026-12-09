import type { Category, Flag, Profile, Transaction } from "@/domain/model";
import { isFlagOpen, isWhtCredit, RULES, whtCredit } from "@/domain/rules";

const sum = (transactions: readonly Transaction[], category: Category, side: "debit" | "credit") =>
  transactions.reduce((total, t) => (t.category === category ? total + t[side] : total), 0);

export function totals(transactions: readonly Transaction[]) {
  return {
    revenue: sum(transactions, "revenue", "credit"),
    operatingExpenses: sum(transactions, "operating_expense", "debit"),
    payroll: sum(transactions, "payroll", "debit"),
    capitalAssets: sum(transactions, "capital_asset", "debit")
  };
}

/**
 * Nigeria Tax Act 2025: small companies (turnover ≤ ₦100m AND fixed assets
 * ≤ ₦250m) pay 0% CIT and no Development Levy; everyone else 30% + 4%. The
 * asset half must be confirmed, so an unconfirmed profile can only overstate.
 */
export function taxPosition(transactions: readonly Transaction[], profile: Profile) {
  const { revenue, operatingExpenses, payroll } = totals(transactions);
  const small = ["NGN_0_25M", "NGN_25M_100M"].includes(profile.turnoverBand) && profile.fixedAssetsUnder250m;
  const citRate = small ? 0 : 0.3;
  const levyRate = small ? 0 : 0.04;
  const taxableProfit = Math.max(revenue - operatingExpenses - payroll, 0);
  const cit = Math.round(taxableProfit * citRate);
  const levy = Math.round(taxableProfit * levyRate);
  const whtCredits = transactions.filter(isWhtCredit).reduce((total, t) => total + whtCredit(t.credit), 0);
  return { small, citRate, levyRate, taxableProfit, cit, levy, whtCredits, net: cit + levy - whtCredits };
}
export type TaxPosition = ReturnType<typeof taxPosition>;

export interface Statement {
  importId: string;
  sourceAccounts: string[];
  count: number;
  startDate: string;
  endDate: string;
}

/** The uploads behind the transactions, in import order. */
export function statements(transactions: readonly Transaction[]): Statement[] {
  const byImport = new Map<string, Statement>();
  for (const t of transactions) {
    const s = byImport.get(t.importId) ?? { importId: t.importId, sourceAccounts: [], count: 0, startDate: t.date, endDate: t.date };
    byImport.set(t.importId, {
      ...s,
      count: s.count + 1,
      startDate: t.date < s.startDate ? t.date : s.startDate,
      endDate: t.date > s.endDate ? t.date : s.endDate,
      sourceAccounts: s.sourceAccounts.includes(t.sourceAccount) ? s.sourceAccounts : [...s.sourceAccounts, t.sourceAccount]
    });
  }
  return [...byImport.values()];
}

/** The self-describing file handed to an accountant: every flag spelled out, nothing to look up. */
export function buildTaxPack(profile: Profile, transactions: readonly Transaction[], flags: readonly Flag[]) {
  const byId = new Map(transactions.map((t) => [t.id, t]));
  const dates = transactions.map((t) => t.date).sort();
  return {
    profile,
    period: { start: dates[0] ?? "", end: dates.at(-1) ?? "" },
    totals: totals(transactions),
    taxPosition: taxPosition(transactions, profile),
    flags: flags.map((flag) => {
      const { severity, title, why, evidence, impactBasis } = RULES[flag.ruleId];
      return { ...flag, severity, title, why, evidence, impactBasis, open: isFlagOpen(flag, byId) };
    }),
    transactions,
    exportedAt: new Date().toISOString()
  };
}
export type TaxPack = ReturnType<typeof buildTaxPack>;

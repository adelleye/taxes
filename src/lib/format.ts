const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 });
export const formatMoney = (value: number): string => money.format(value);
/** Money in positive, money out negative: one of debit and credit is always zero. */
export const signedAmount = (row: { debit: number; credit: number }): number => row.credit - row.debit;

export const isUnknownPayee = (counterparty: string): boolean => counterparty.trim().toLowerCase() === "unknown";
export const payeeLabel = (counterparty: string): string =>
  isUnknownPayee(counterparty) ? "Not shown by bank" : counterparty;

// Codes and tax/bank acronyms that stay uppercase in a humanized narration.
const ACRONYMS = new Set(
  "WHT VAT PAYE CIT TIN NRS FIRS LIRS PPT INV PO REF ATM POS NIP NIBSS USSD NGN USD GBP EUR GTB UBA FBN FCMB".split(" ")
);
const MONTHS = new Set(
  "JANUARY FEBRUARY MARCH APRIL MAY JUNE JULY AUGUST SEPTEMBER OCTOBER NOVEMBER DECEMBER".split(" ")
);
const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();

/** Banks send ALL CAPS; show sentence case. Display only — exports keep the raw text. */
export function humanizeNarration(text: string): string {
  return text
    .trim()
    .split(/\s+/)
    .map((word, index) => {
      const upper = word.toUpperCase();
      if (MONTHS.has(upper)) return capitalize(word);
      if (/\d/.test(word) || (word === upper && ACRONYMS.has(upper))) return word;
      return index === 0 ? capitalize(word) : word.toLowerCase();
    })
    .join(" ");
}

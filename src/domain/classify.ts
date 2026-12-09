import type { Category, Transaction } from "@/domain/model";

/**
 * Word-boundary keyword match. Plain `includes` matches inside words —
 * "CURRENT" contains "RENT", "PAYEE" contains "PAYE" — and silently
 * misclassifies. Boundaries apply only where the keyword edge is a word
 * character, so "INV-" still matches "INV-1001". List plurals explicitly.
 */
export function hasKeyword(text: string, keywords: readonly string[]): boolean {
  return keywords.some((keyword) => keywordPattern(keyword).test(text));
}

const patterns = new Map<string, RegExp>();
function keywordPattern(keyword: string): RegExp {
  const cached = patterns.get(keyword);
  if (cached) return cached;
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${/^\w/.test(keyword) ? "\\b" : ""}${escaped}${/\w$/.test(keyword) ? "\\b" : ""}`);
  patterns.set(keyword, pattern);
  return pattern;
}

type Side = "debit" | "credit" | "any";
type Match = readonly [side: Side, category: Category, confidence: number, keywords: readonly string[]];

// First match wins. Precision over recall: a miss lands in "uncategorized",
// where a rule forces a human decision; a wrong match silently skews the tax.
const MATCHES: readonly Match[] = [
  ["credit", "director_funding", 0.94, ["TRANSFER FROM DIRECTOR", "DIRECTOR FUNDING", "WORKING CAPITAL"]],
  ["any", "reversal", 0.9, ["REVERSAL", "REVERSALS", "TRANSFER ERROR", "NIP TRANSFER ERROR"]],
  ["credit", "revenue", 0.92, ["CUSTOMER PAYMENT", "PAYSTACK SETTLEMENT", "INV-"]],
  ["debit", "payroll", 0.95, ["SALARY", "SALARIES", "PAYROLL", "PENSION", "PAYE"]],
  ["debit", "capital_asset", 0.91, ["LAPTOP", "LAPTOPS", "GENERATOR", "GENERATORS", "VEHICLE", "VEHICLES", "MACHINERY", "EQUIPMENT"]],
  ["debit", "owner_drawings", 0.9, ["FOUNDER DRAWING", "DIRECTOR DRAWING", "OWNER DRAWING"]],
  // Bank charges, duties and levies: deductible costs, NOT tax payments.
  ["debit", "operating_expense", 0.9, [
    "COMMISSION", "STAMP DUTY", "EMT LEVY", "ELECTRONIC MONEY TRANSFER LEVY", "TRANSFER LEVY", "TRANSFER FEE",
    "NIP CHARGE", "SMS ALERT", "SMS CHARGE", "ALERT CHARGE", "ACCOUNT MAINTENANCE", "MAINTENANCE FEE",
    "BANK CHARGE", "BANK CHARGES", "SERVICE CHARGE", "USSD CHARGE", "VAT ON", "VALUE ADDED TAX"
  ]],
  ["debit", "operating_expense", 0.7, ["POS PURCHASE", "POINT OF SALE PURCHASE", "WEB PURCHASE", "CARD PURCHASE"]],
  ["debit", "operating_expense", 0.86, ["OFFICE RENT", "RENT", "DIESEL", "SUPPLY", "SUPPLIES", "VENDOR", "VENDORS"]],
  // Contractors are services, not payroll (payroll means employees on PAYE).
  ["debit", "operating_expense", 0.8, [
    "TECHNICAL FEE", "TECHNICAL FEES", "PROFESSIONAL FEE", "PROFESSIONAL FEES", "CONSULTANCY", "CONSULTING FEE",
    "CONTRACTOR", "CONTRACTORS", "RETAINER", "LEGAL FEE", "LEGAL FEES", "AUDIT FEE", "AUDIT FEES"
  ]],
  // Unambiguous Nigerian service vendors: hosting, payments, telco, power, software.
  ["debit", "operating_expense", 0.75, [
    "HOST AFRICA", "HOSTAFRICA", "FLUTTERWAVE", "PAYSTACK", "INTERSWITCH", "REMITA", "GODADDY", "NAMECHEAP", "AWS",
    "AMAZON WEB SERVICES", "GOOGLE CLOUD", "GOOGLE WORKSPACE", "MICROSOFT", "ZOOM", "SLACK", "HOSTING",
    "DOMAIN RENEWAL", "SUBSCRIPTION", "MTN", "AIRTEL", "GLO NG", "9MOBILE", "SPECTRANET", "STARLINK", "DSTV",
    "EKEDC", "IKEDC", "AEDC", "PHCN", "INTERNET SUBSCRIPTION", "INTERNET SERVICE", "INTERNET BILL", "DATA BUNDLE",
    "AIRTIME", "FUEL", "UBER", "BOLT NG", "INSURANCE", "ADVERT", "ADVERTISEMENT", "ADVERTISING", "MARKETING",
    "SOFTWARE LICENSE", "SOFTWARE LICENCE"
  ]],
  ["debit", "tax_payment", 0.88, ["FIRS", "NRS", "LIRS", "PAYE", "CIT", "WHT REMITTANCE", "VAT REMITTANCE", "VAT PAYMENT", "TAXPRO", "REV360"]]
];

/** Debits at or below this are bank-charge shaped whatever the narration says. */
const MICRO_DEBIT = 1000;

export function classify(row: Pick<Transaction, "description" | "counterparty" | "debit" | "credit">): {
  category: Category;
  confidence: number;
} {
  const text = `${row.description} ${row.counterparty}`.toUpperCase();
  const side: Side = row.credit > 0 ? "credit" : "debit";
  const match = MATCHES.find(([s, , , keywords]) => (s === "any" || s === side) && hasKeyword(text, keywords));
  if (match) return { category: match[1], confidence: match[2] };
  // Unexplained credits are presumed revenue, as an auditor would; tiny
  // debits are immaterial fees. Everything else needs a human.
  if (side === "credit") return { category: "revenue", confidence: 0.55 };
  if (row.debit > 0 && row.debit <= MICRO_DEBIT) return { category: "operating_expense", confidence: 0.6 };
  return { category: "uncategorized", confidence: 0.45 };
}

/** "Same kind of payment": digits and punctuation collapse, payee names survive. */
export function narrationSignature(row: Pick<Transaction, "description" | "counterparty">): string {
  return `${row.description} ${row.counterparty}`
    .toUpperCase()
    .replace(/\d+/g, "#")
    .replace(/[^A-Z#]+/g, " ")
    .trim();
}

/** Untouched rows on the same money side with the same signature: they follow a human's edit. */
export function similarUnreviewedIds(edited: Transaction, transactions: readonly Transaction[]): string[] {
  const signature = narrationSignature(edited);
  const isCredit = edited.credit > 0;
  return transactions
    .filter(
      (t) =>
        t.id !== edited.id &&
        !t.reviewedByUser &&
        t.category !== edited.category &&
        t.credit > 0 === isCredit &&
        narrationSignature(t) === signature
    )
    .map((t) => t.id);
}

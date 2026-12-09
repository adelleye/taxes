import type { TaxPack } from "@/domain/summary";
import { formatMoney, payeeLabel } from "@/lib/format";

const esc = (value: string): string =>
  value.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`);

const row = (cells: readonly string[], tag = "td") => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join("")}</tr>`;

const table = (head: readonly string[], rows: readonly (readonly string[])[]) =>
  `<table><thead>${row(head, "th")}</thead><tbody>${rows.map((r) => row(r)).join("")}</tbody></table>`;

const stat = (label: string, value: string) => `<div><p class="label">${label}</p><p class="value">${value}</p></div>`;

/** A printable one-pager for the accountant: profile, totals, every flag, every row. */
export function renderTaxPackHtml(pack: TaxPack): string {
  const { profile, totals, flags, transactions, period } = pack;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Nigeria Tax Workbench - Tax Pack</title>
<style>
  body { font-family: Arial, sans-serif; color: #17201b; margin: 40px; line-height: 1.45; }
  h1 { font-size: 28px; margin: 0 0 12px; } h2 { font-size: 18px; margin: 28px 0 12px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 12px; }
  th, td { border: 1px solid #d9dedb; padding: 8px; text-align: left; vertical-align: top; }
  th { background: #f5f7f6; } .meta { color: #536158; font-size: 13px; }
  .summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
  .summary div { border: 1px solid #d9dedb; padding: 10px; border-radius: 6px; }
  .label { color: #536158; font-size: 11px; text-transform: uppercase; } .value { font-size: 18px; font-weight: 700; }
  @media print { body { margin: 18mm; } button { display: none; } }
</style></head>
<body>
<button onclick="window.print()">Print or save as PDF</button>
<h1>Nigeria Tax Workbench Tax Pack</h1>
<p class="meta">${esc(profile.legalName)} | ${esc(profile.rcNumber)} | ${esc(period.start)} to ${esc(period.end)}</p>
<p class="meta">Deterministic review output only. This pack does not file taxes and does not provide autonomous tax advice.</p>
<h2>Summary</h2>
<section class="summary">
  ${stat("Revenue", formatMoney(totals.revenue))}${stat("Operating expenses", formatMoney(totals.operatingExpenses))}
  ${stat("Payroll", formatMoney(totals.payroll))}${stat("Capital assets", formatMoney(totals.capitalAssets))}
  ${stat("Open flags", String(flags.filter((f) => f.open).length))}${stat("Review flags", String(flags.length))}
</section>
<h2>Errors, Warnings, Suggestions</h2>
${table(
  ["Severity", "Rule", "Rationale", "Evidence required", "Impact", "Status"],
  flags.map((f) => [esc(f.severity), esc(f.ruleId), esc(f.why), f.evidence.map(esc).join("<br />"), formatMoney(f.impact), `${f.open ? "open" : "resolved"} / ${f.decision}`])
)}
<h2>Transactions</h2>
${table(
  ["Date", "Description", "Customer / supplier", "Debit", "Credit", "Category", "Evidence"],
  transactions.map((t) => [esc(t.date), esc(t.description), esc(payeeLabel(t.counterparty)), t.debit ? formatMoney(t.debit) : "", t.credit ? formatMoney(t.credit) : "", t.category, t.evidence])
)}
</body></html>`;
}

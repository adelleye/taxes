import clsx from "clsx";
import { SECTIONS } from "@/components/progress";
import { InfoHint } from "@/components/ui/InfoHint";
import type { TaxPosition } from "@/domain/summary";
import { formatMoney } from "@/lib/format";

/** Section nav that follows the user's progress, plus the running tax estimate. */
export function Sidebar({ step, position }: { step: number; position: TaxPosition | null }) {
  return (
    <aside className="side" aria-label="Workbench navigation">
      <div className="brand">
        <div className="brand-mark">₦</div>
        <div>
          <div className="brand-name">Tax Workbench</div>
          <div className="brand-sub">Nigeria company review</div>
        </div>
      </div>

      <p className="nav-label">Your review</p>
      <nav className="nav">
        {SECTIONS.map((section, index) => (
          <a key={section.id} className={clsx("nav-item", index === step && "active", index < step && "done")} href={`#${section.id}`} aria-current={index === step ? "step" : undefined}>
            <span className="nav-dot">{index + 1}</span>
            {section.label}
          </a>
        ))}
      </nav>

      <div className="progress-wrap">
        <div className="progress" aria-hidden="true">
          <div className="progress-fill" style={{ transform: `scaleX(${(step + 1) / SECTIONS.length})` }} />
        </div>
        <p className="progress-text">Step {step + 1} of {SECTIONS.length}</p>
      </div>

      <TaxCard position={position} />
    </aside>
  );
}

function headline(p: TaxPosition): [heading: string, note: string] {
  if (p.net < 0) return ["Estimated refund", "You may be owed money back."];
  if (p.small) return ["Estimated tax", "0% small-company rate applied (NTA 2025)."];
  if (p.net === 0) return ["Estimated tax", "No taxable profit yet from the classified rows."];
  return ["Estimated tax to set aside", "A guide for what to put aside."];
}

function TaxCard({ position }: { position: TaxPosition | null }) {
  const [heading, note] = position ? headline(position) : ["Estimated tax", "We’ll work this out from your transactions."];
  return (
    <section className="tax-card">
      <div className="tax-top">
        <span className="tax-label">{heading}</span>
        {position ? <TaxBreakdown position={position} /> : null}
      </div>
      {position ? <strong className="tax-value num">{formatMoney(Math.abs(position.net))}</strong> : <span className="tax-empty">Load a statement to estimate</span>}
      <p className="tax-note">{note}</p>
    </section>
  );
}

function TaxBreakdown({ position: p }: { position: TaxPosition }) {
  const lines: readonly [string, string][] = [
    ["Taxable profit", formatMoney(p.taxableProfit)],
    [`Company tax at ${Math.round(p.citRate * 100)}%`, formatMoney(p.cit)],
    [`Development levy at ${Math.round(p.levyRate * 100)}%`, formatMoney(p.levy)],
    ["Tax already withheld (WHT)", `−${formatMoney(p.whtCredits)}`]
  ];
  return (
    <InfoHint label="How this estimate is calculated" title="How we estimate this" className="tax-info" side="bottom">
      <p className="info-lead">
        {p.small
          ? "Your profile meets the Nigeria Tax Act 2025 small-company test (turnover ≤ ₦100m and fixed assets ≤ ₦250m): 0% company income tax and no Development Levy."
          : "Revenue credits minus operating expense and payroll debits, taxed at standard-company rates under the Nigeria Tax Act 2025."}
      </p>
      <dl className="info-breakdown">
        {lines.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="num">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="info-foot">Capital purchases aren’t deducted here — capital allowances are claimed in the filing itself. Your accountant confirms the final figure.</p>
    </InfoHint>
  );
}

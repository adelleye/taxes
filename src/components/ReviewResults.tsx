"use client";

import clsx from "clsx";
import { ArrowRight, Check, ChevronRight, FileText, Flag as FlagIcon, Sparkles, TriangleAlert, type LucideIcon } from "lucide-react";
import { memo, useId, useState } from "react";
import { CATEGORY_LABELS, EVIDENCE_LABELS, SEVERITIES, type Decision, type Flag, type Severity, type Transaction } from "@/domain/model";
import { RULES } from "@/domain/rules";
import { formatMoney, humanizeNarration, signedAmount } from "@/lib/format";

const DECISIONS = [
  { decision: "accepted", label: "Accept", className: "sbtn", icon: <Check size={14} strokeWidth={2.6} aria-hidden="true" /> },
  { decision: "rejected", label: "Reject", className: "sbtn reject", icon: null }
] as const;

const LOOK: Record<Severity, { cls: string; label: string; dot: string; icon: LucideIcon }> = {
  error: { cls: "err", label: "Must fix", dot: "gl-mustfix", icon: FlagIcon },
  warning: { cls: "warn", label: "Worth a look", dot: "gl-look", icon: TriangleAlert },
  suggestion: { cls: "suggestion", label: "Savings", dot: "gl-save", icon: Sparkles }
};

interface ResultsProps {
  /** Open flags only: fixed or decided ones stay in the export, not the queue. */
  flags: readonly Flag[];
  byId: ReadonlyMap<string, Transaction>;
  onFocus: (transactionId: string) => void;
  onDecide: (flagId: string, decision: Decision) => void;
}

// Memoized: a big statement raises over a thousand cards; callers pass stable callbacks.
export const ReviewResults = memo(function ReviewResults({ flags, byId, onFocus, onDecide }: ResultsProps) {
  const [filter, setFilter] = useState<Severity | "all">("all");
  const groups = SEVERITIES.map((severity) => ({ severity, flags: flags.filter((f) => RULES[f.ruleId].severity === severity) }));
  const shown = groups.filter((g) => g.flags.length > 0 && (filter === "all" || filter === g.severity));
  const tabs: readonly [Severity | "all", string, number][] = [["all", "All", flags.length], ...groups.map((g): [Severity, string, number] => [g.severity, LOOK[g.severity].label, g.flags.length])];

  return (
    <div className="review-results">
      <div className="segctl" role="tablist" aria-label="Review result filters">
        {tabs.map(([value, label, count]) => (
          <button key={value} type="button" role="tab" className={filter === value ? "seg active" : "seg"} aria-selected={filter === value} onClick={() => { setFilter(value); }}>
            {label}
            <span className="sc num">{count}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="empty-state">
          <div>
            <strong>{filter === "all" ? "All flags handled" : "Nothing open here"}</strong>
            <p>Every flag here has been fixed or decided. The full trail stays in the exported pack.</p>
          </div>
        </div>
      ) : (
        shown.map((group) => (
          <section className="flag-group" key={group.severity}>
            <div className="group-label">
              <span className={`gl-dot ${LOOK[group.severity].dot}`} />
              {LOOK[group.severity].label} · {group.flags.length}
            </div>
            {group.flags.map((flag) => (
              <FlagCard key={flag.id} flag={flag} transaction={byId.get(flag.transactionIds[0] ?? "")} onFocus={onFocus} onDecide={onDecide} />
            ))}
          </section>
        ))
      )}
    </div>
  );
});

// Gets its resolved row, not the lookup map: an untouched row keeps its identity, so editing one row re-renders only its cards.
const FlagCard = memo(function FlagCard({ flag, transaction: t, onFocus, onDecide }: { flag: Flag; transaction: Transaction | undefined } & Pick<ResultsProps, "onFocus" | "onDecide">) {
  const rule = RULES[flag.ruleId];
  const look = LOOK[rule.severity];
  const Icon = look.icon;
  return (
    <article className={`flag ${look.cls}`} id={`flag-${flag.id}`}>
      <div className="flag-pad">
        <div className="flag-top">
          <span className="flag-badge" aria-hidden="true"><Icon /></span>
          <div className="flag-head">
            <div className="flag-kicker">{look.label}</div>
            <h4>{rule.title}</h4>
            <p className="flag-sub">{rule.why}</p>
          </div>
        </div>

        {t ? (
          <div className="flag-txn">
            <div>
              <div className="ftxn-l">Transaction</div>
              <div className="ftxn-n">{humanizeNarration(t.description)}</div>
            </div>
            <div className={t.debit > 0 ? "ftxn-a num neg" : "ftxn-a num"}>{formatMoney(signedAmount(t))}</div>
          </div>
        ) : null}

        <div className="flag-ev">
          <FileText aria-hidden="true" />
          <span><b>Evidence needed:</b> {rule.evidence.join(", ")}.</span>
        </div>

        <div className="flag-actions">
          <div className="verdict-actions" role="group" aria-label={`Decision for ${rule.title}`}>
            {DECISIONS.map(({ decision, label, className, icon }) => {
              const selected = flag.decision === decision;
              return (
                <button key={decision} type="button" className={clsx(className, selected && `selected-${decision}`)} aria-pressed={selected} onClick={() => { onDecide(flag.id, selected ? "pending" : decision); }}>
                  {icon}
                  {label}
                </button>
              );
            })}
          </div>
          <div className="spacer" />
          {t ? (
            <button type="button" className="flink" onClick={() => { onFocus(t.id); }}>
              Open transaction
              <ArrowRight aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
      <div className="flag-rule" />
      <WhyFlagged flag={flag} transaction={t} />
    </article>
  );
});

function WhyFlagged({ flag, transaction: t }: { flag: Flag; transaction: Transaction | undefined }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const confidence = Math.round(flag.confidence * 100);
  return (
    <div className="disc">
      <button type="button" className="disc-t" aria-expanded={open} aria-controls={panelId} onClick={() => { setOpen(!open); }}>
        <span className="chev"><ChevronRight aria-hidden="true" /></span>
        Why we flagged this
      </button>
      <div id={panelId} className={open ? "disc-panel open" : "disc-panel"}>
        <div className="disc-panel-inner">
          <div className="disc-body">
            <div className="metrics">
              <div className="metric">
                <div className="m-label">Impact</div>
                <div className="m-value num">{formatMoney(flag.impact)}</div>
                <div className="m-note">{RULES[flag.ruleId].impactBasis}</div>
              </div>
              <div className="metric hl">
                <div className="m-label">Confidence</div>
                <div className="m-value num">{confidence}%</div>
                <div className="conf-bar"><div className="conf-fill" style={{ transform: `scaleX(${open ? flag.confidence : 0})` }} /></div>
              </div>
              <div className="metric">
                <div className="m-label">Rule ID</div>
                <div className="ruleid">{flag.ruleId}</div>
              </div>
            </div>
            {t ? (
              <dl className="meta">
                {([["Date", t.date], ["Category", CATEGORY_LABELS[t.category]], ["Evidence", EVIDENCE_LABELS[t.evidence]], ["Account", t.sourceAccount]] as const).map(([label, value]) => (
                  <div className="meta-row" key={label}>
                    <dt className="meta-k">{label}</dt>
                    <dd className="meta-v">{value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

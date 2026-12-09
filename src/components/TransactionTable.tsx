"use client";

import { ChevronLeft, ChevronRight, Search, Trash2, Upload, X } from "lucide-react";
import { memo, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/Button";
import { plural } from "@/components/progress";
import { InfoHint } from "@/components/ui/InfoHint";
import { optionsOf, Select } from "@/components/ui/Select";
import { CATEGORIES, CATEGORY_HINTS, CATEGORY_LABELS, EVIDENCE, EVIDENCE_LABELS, type Category, type Transaction } from "@/domain/model";
import { needsEvidence } from "@/domain/rules";
import { statements } from "@/domain/summary";
import { formatMoney, humanizeNarration, isUnknownPayee, payeeLabel, signedAmount } from "@/lib/format";

export type Edit = Partial<Pick<Transaction, "category" | "evidence">>;
/** "Open transaction" clicks; `n` makes re-opening the same row a new request. */
export interface Focus {
  id: string;
  n: number;
}

const PAGE = 50;
// Below this nobody attaches an invoice (₦50 NIP fees, stamp duty); nagging buries the rows that matter.
const REVIEW_MINIMUM = 10_000;
const CATEGORY_OPTIONS = optionsOf(CATEGORIES, CATEGORY_LABELS, CATEGORY_HINTS);
const EVIDENCE_OPTIONS = optionsOf(EVIDENCE, EVIDENCE_LABELS);
const TONE: Record<Category, string> = {
  revenue: "rev",
  director_funding: "dir",
  operating_expense: "op",
  tax_payment: "op",
  payroll: "pay",
  capital_asset: "cap",
  reversal: "reversal",
  owner_drawings: "own",
  uncategorized: "neutral"
};

type Status = "reviewed" | "action" | "review" | "auto";
const statusOf = (t: Transaction): Status => {
  if (t.reviewedByUser) return "reviewed";
  if (needsEvidence(t)) return "action";
  return t.evidence === "none" && t.debit >= REVIEW_MINIMUM ? "review" : "auto";
};
const ROW_CLASS: Record<Status, string> = { reviewed: "", action: "row-flag-err", review: "row-flag-warn", auto: "" };
const TAG: Record<Exclude<Status, "auto">, [string, string]> = { reviewed: ["tag-ok", "Reviewed"], action: ["tag-action", "Action"], review: ["tag-review", "Review"] };

const haystack = (t: Transaction) =>
  [t.date, t.description, t.counterparty, t.sourceAccount, CATEGORY_LABELS[t.category], EVIDENCE_LABELS[t.evidence], t.debit, t.credit].join(" ").toLowerCase();

interface TableProps {
  transactions: readonly Transaction[];
  search: string;
  focus: Focus | null;
  busy: boolean;
  onSearch: (search: string) => void;
  onEdit: (id: string, edit: Edit) => void;
  onUpload: () => void;
  onRemoveStatement: (importId: string) => void;
  onClearAll: () => void;
}

// Memoized so typing elsewhere doesn't re-render thousands of rows; callers pass stable callbacks.
export const TransactionTable = memo(function TransactionTable({ transactions, search, focus, busy, onSearch, onEdit, onUpload, onRemoveStatement, onClearAll }: TableProps) {
  const [evidenceOnly, setEvidenceOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [servedFocus, setServedFocus] = useState(focus);
  const query = search.trim().toLowerCase();
  const visible = useMemo(() => transactions.filter((t) => (!evidenceOnly || needsEvidence(t)) && (query === "" || haystack(t).includes(query))), [transactions, evidenceOnly, query]);
  const missing = useMemo(() => transactions.filter(needsEvidence).length, [transactions]);
  const reviewed = useMemo(() => transactions.filter((t) => t.reviewedByUser).length, [transactions]);
  const pages = Math.max(1, Math.ceil(visible.length / PAGE));
  const current = Math.min(page, pages - 1);

  // A new focus request turns to the row's page during render, then scrolls once it's on screen.
  if (focus !== servedFocus) {
    setServedFocus(focus);
    const index = visible.findIndex((t) => t.id === focus?.id);
    if (index >= 0) setPage(Math.floor(index / PAGE));
  }
  useEffect(() => {
    if (focus) document.getElementById(`transaction-${focus.id}`)?.scrollIntoView({ block: "center" });
  }, [focus]);

  const filter = (apply: () => void) => {
    setPage(0);
    apply();
  };

  return (
    <>
      <div className="table-head-strip">
        <div className="ts-title">Bank statement</div>
        <div className="ts-sub num">{plural(transactions.length, "transaction")} · {reviewed} reviewed by you</div>
      </div>
      <div className="filters">
        <label className="search">
          <span className="sr-only">Search transactions</span>
          <Search size={16} aria-hidden="true" />
          <input type="text" inputMode="search" value={search} onChange={(event) => { filter(() => { onSearch(event.target.value); }); }} placeholder="Search description, payee, category, amount" autoComplete="off" spellCheck={false} />
          {search ? (
            <button className="search-clear" type="button" onClick={() => { filter(() => { onSearch(""); }); }} aria-label="Clear transaction search">
              <X size={15} aria-hidden="true" />
            </button>
          ) : null}
        </label>
        {missing > 0 || evidenceOnly ? (
          <button type="button" className="filter-toggle" aria-pressed={evidenceOnly} onClick={() => { filter(() => { setEvidenceOnly(!evidenceOnly); }); }}>
            <span className="tg" aria-hidden="true" />
            Needs evidence · {missing}
          </button>
        ) : null}
        {visible.length < transactions.length ? <span className="count-pill num" role="status">Showing {visible.length} of {transactions.length}</span> : null}
      </div>
      <Statements transactions={transactions} busy={busy} onUpload={onUpload} onRemove={onRemoveStatement} onClearAll={onClearAll} />

      {visible.length === 0 ? (
        <div className="empty-state table-empty">
          <div>
            <strong>No matching transactions</strong>
            <p>Adjust the search or filters.</p>
          </div>
        </div>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Description</th>
                <th>
                  <span className="th-help">
                    Customer / supplier
                    <InfoHint label="What customer or supplier means" title="Customer or supplier">
                      <p>The other person or business on this bank line. Some banks don’t provide it separately, so read the narration instead.</p>
                    </InfoHint>
                  </span>
                </th>
                <th className="right">Amount</th>
                <th>Category</th>
                <th>Evidence</th>
                <th className="right">Status</th>
              </tr>
            </thead>
            <tbody>
              {visible.slice(current * PAGE, (current + 1) * PAGE).map((t) => (
                <Row key={t.id} transaction={t} focused={t.id === focus?.id} onEdit={onEdit} />
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 ? (
        <div className="table-pager" aria-label="Transaction pages">
          <span className="pager-range num">Showing {current * PAGE + 1}-{Math.min(visible.length, (current + 1) * PAGE)} of {visible.length}</span>
          <div className="pager-actions">
            <button type="button" className="pager-btn" disabled={current === 0} onClick={() => { setPage(current - 1); }}>
              <ChevronLeft size={16} aria-hidden="true" />
              Previous
            </button>
            <span className="pager-page num">{current + 1} / {pages}</span>
            <button type="button" className="pager-btn" disabled={current === pages - 1} onClick={() => { setPage(current + 1); }}>
              Next
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      <div className="legend">
        <span><span className="lz lz-reviewed" />Reviewed by user</span>
        <span><span className="lz lz-missing" />Evidence missing</span>
        <span><span className="lz lz-material" />Material item</span>
      </div>
    </>
  );
});

function Row({ transaction: t, focused, onEdit }: { transaction: Transaction; focused: boolean; onEdit: (id: string, edit: Edit) => void }) {
  const status = statusOf(t);
  const tag = status === "auto" ? null : TAG[status];
  return (
    <tr id={`transaction-${t.id}`} className={`${ROW_CLASS[status]}${focused ? " focused" : ""}`}>
      <td className="t-date num">{t.date}</td>
      <td>
        <div className="t-desc" title={t.description}>{humanizeNarration(t.description)}</div>
        <div className="t-ref">{t.sourceAccount}</div>
      </td>
      <td className={isUnknownPayee(t.counterparty) ? "muted-cell" : undefined}>{payeeLabel(t.counterparty)}</td>
      <td className={t.debit > 0 ? "t-amt neg num" : "t-amt num"}>{formatMoney(signedAmount(t))}</td>
      <td>
        <Select className="select-cat" label={`Category for ${t.description}`} value={t.category} options={CATEGORY_OPTIONS} onChange={(category) => { onEdit(t.id, { category }); }} start={<span className={`dot dot-${TONE[t.category]}`} aria-hidden="true" />} />
      </td>
      <td>
        <Select className="select-ev" label={`Evidence status for ${t.description}`} value={t.evidence} options={EVIDENCE_OPTIONS} onChange={(evidence) => { onEdit(t.id, { evidence }); }} />
      </td>
      <td className="status">
        {tag ? (
          <span className={`tag ${tag[0]}`}><span className="tg" />{tag[1]}</span>
        ) : (
          <span className="pct num">{Math.round(t.confidence * 100)}%</span>
        )}
      </td>
    </tr>
  );
}

function Statements({ transactions, busy, onUpload, onRemove, onClearAll }: { transactions: readonly Transaction[]; busy: boolean; onUpload: () => void; onRemove: (importId: string) => void; onClearAll: () => void }) {
  const list = useMemo(() => statements(transactions), [transactions]);
  return (
    <div className="statement-tools">
      <div className="statement-manager">
        <ul className="statement-chips" aria-label="Imported statements">
          {list.map((s) => {
            // Bullets instead of the bank's asterisk masking, which rides above the baseline.
            const label = s.sourceAccounts.join(", ").replace(/\*/g, "•");
            return (
              <li key={s.importId} className="statement-chip" title={`${plural(s.count, "transaction")} · ${s.startDate} to ${s.endDate}`}>
                <span className="sc-name">{label}</span>
                <span className="sc-count num">{s.count}</span>
                <button type="button" className="sc-remove" aria-label={`Remove ${label} statement`} onClick={() => { onRemove(s.importId); }}>
                  <X size={14} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="statement-manager-actions">
          <Button primary icon={<Upload size={16} aria-hidden="true" />} disabled={busy} onClick={onUpload}>{busy ? "Importing…" : "Add statement"}</Button>
          <Button icon={<Trash2 size={16} aria-hidden="true" />} onClick={onClearAll}>Clear all</Button>
        </div>
      </div>
    </div>
  );
}

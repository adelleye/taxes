"use client";

import clsx from "clsx";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { Button } from "@/components/Button";
import { CompanyForm } from "@/components/CompanyForm";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ExportPanel } from "@/components/ExportPanel";
import { MappingCard, type PendingImport } from "@/components/MappingCard";
import { NextStep } from "@/components/NextStep";
import { plural, STEP, stageOf } from "@/components/progress";
import { ReviewResults } from "@/components/ReviewResults";
import { Sidebar } from "@/components/Sidebar";
import { useToast } from "@/components/Toast";
import { TransactionTable, type Edit, type Focus } from "@/components/TransactionTable";
import { similarUnreviewedIds } from "@/domain/classify";
import { previewCsv, toTransactions, type ImportPreview } from "@/domain/import/csv";
import { EMPTY_PROFILE, isProfileReady, type Decision, type Flag, type Profile, type ReviewState, type Transaction } from "@/domain/model";
import { decide, flagsOf, isFlagOpen, markStale, needsEvidence, RULES, runReview } from "@/domain/rules";
import { taxPosition } from "@/domain/summary";
import { loadMappings, rememberMapping } from "@/lib/storage";
import { useStableCallback } from "@/lib/use-stable-callback";
import { useWorkspacePersistence, type Persistence } from "@/lib/use-workspace-persistence";

/** One statement upload, start to finish. */
type ImportState =
  | { kind: "idle" }
  | { kind: "reading" }
  | { kind: "mapping"; pending: PendingImport; text: string }
  | { kind: "done"; text: string }
  | { kind: "failed"; text: string };

const IDLE: ImportState = { kind: "idle" };
const NOT_RUN: ReviewState = { kind: "not_run" };

const scrollTo = (id: string) => {
  window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: "start" }), 0);
};

export function Workbench() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [profile, setProfile] = useState<Profile>(EMPTY_PROFILE);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [review, setReview] = useState<ReviewState>(NOT_RUN);
  const [importState, setImport] = useState<ImportState>(IDLE);
  const [search, setSearch] = useState("");
  const [focus, setFocus] = useState<Focus | null>(null);
  const [toast, showToast] = useToast();

  // Storage holds exactly this; no transactions means nothing worth keeping.
  const snapshot = useMemo(() => (transactions.length > 0 ? { profile, transactions, review } : null), [profile, transactions, review]);
  const persistence = useWorkspacePersistence(snapshot, (saved) => {
    setProfile(saved.profile);
    setTransactions(saved.transactions);
    setReview(saved.review);
  });

  // Each value depends on as little as possible, so typing in the company
  // form doesn't hand the table or flag list new props.
  const byId = useMemo(() => new Map(transactions.map((t) => [t.id, t])), [transactions]);
  const openFlags = useMemo(() => flagsOf(review).filter((f) => isFlagOpen(f, byId)), [review, byId]);
  const missingEvidence = useMemo(() => transactions.filter(needsEvidence).length, [transactions]);
  const position = useMemo(() => (transactions.length > 0 ? taxPosition(transactions, profile) : null), [transactions, profile]);
  const mustFix = openFlags.filter((f) => RULES[f.ruleId].severity === "error").length;
  const stage = stageOf({ profileReady: isProfileReady(profile), transactionCount: transactions.length, review: review.kind, mustFix, missingEvidence });

  const addStatement = (preview: Extract<ImportPreview, { status: "ready" }>): ImportState => {
    const { rows, issues, checks } = preview.parsed;
    setTransactions((current) => [...current, ...toTransactions(rows, crypto.randomUUID())]);
    setReview(NOT_RUN);
    return { kind: "done", text: `Statement imported: ${[plural(rows.length, "transaction"), plural(issues.length, "skipped row"), ...checks].join(" · ")}.` };
  };

  const upload = useStableCallback(() => {
    if (stage === "company") scrollTo("company");
    else fileInput.current?.click();
  });

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setImport({ kind: "reading" });
    try {
      const csv = await file.text();
      const preview = previewCsv(csv, loadMappings());
      if (preview.status === "ready") setImport(addStatement(preview));
      else if (preview.status === "failed") setImport({ kind: "failed", text: preview.message });
      else setImport({ kind: "mapping", text: preview.message, pending: { csv, fileName: file.name, headers: preview.headers, mapping: preview.mapping } });
    } catch (error) {
      setImport({ kind: "failed", text: `Couldn’t read this file. ${error instanceof Error ? error.message : ""}` });
    } finally {
      input.value = "";
    }
  };

  // A category edit teaches the statement: untouched rows with the same narration follow, with an undo.
  const edit = useStableCallback((id: string, change: Edit) => {
    const original = byId.get(id);
    if (!original) return;
    const edited = { ...original, ...change, reviewedByUser: true };
    const similar = new Set(change.category ? similarUnreviewedIds(edited, transactions) : []);
    const before = transactions.filter((t) => similar.has(t.id));
    const apply = (t: Transaction): Transaction => {
      if (t.id === id) return edited;
      return similar.has(t.id) ? { ...t, category: edited.category, confidence: 0.8 } : t;
    };
    setTransactions(transactions.map(apply));
    setReview(markStale);
    if (before.length === 0) return;
    showToast(`Also applied to ${plural(before.length, "similar transaction")} from the same payee.`, () => {
      const prior = new Map(before.map((t) => [t.id, t]));
      // Rows the user touched since keep their manual choice: undo never outranks a human.
      setTransactions((current) => current.map((t) => (t.reviewedByUser ? t : (prior.get(t.id) ?? t))));
      showToast(`Reverted ${plural(before.length, "similar transaction")}. The row you edited kept its category.`);
    });
  });

  const removeStatement = useStableCallback((importId: string) => {
    setTransactions((current) => current.filter((t) => t.importId !== importId));
    setReview(NOT_RUN);
  });

  const clearAll = useStableCallback(() => {
    if (!window.confirm("Remove all imported statements and start over? This can’t be undone.")) return;
    setTransactions([]);
    setReview(NOT_RUN);
    setSearch("");
    setFocus(null);
    setImport(IDLE);
  });

  const reviewNow = useStableCallback(() => {
    setReview({ kind: "current", flags: runReview(transactions, profile) });
    setImport((current) => (current.kind === "done" || current.kind === "failed" ? IDLE : current));
    scrollTo("review");
  });

  const changeProfile = (next: Profile) => {
    setProfile(next);
    setReview(markStale);
  };
  const decideFlag = useStableCallback((flagId: string, decision: Decision) => {
    setReview((current) => decide(current, flagId, decision));
  });
  const focusTransaction = useStableCallback((id: string) => {
    setSearch("");
    setFocus((current) => ({ id, n: (current?.n ?? 0) + 1 }));
  });

  const [saveLabel, saveTone] = saveBadge(persistence, snapshot !== null, importState.kind === "failed");
  const busy = importState.kind === "reading";

  return (
    <div className="shell">
      <Sidebar step={STEP[stage]} position={position} />
      <main className="main">
        <div className="topbar">
          <span className={clsx("saved", `saved-${saveTone}`)} role={saveTone === "error" ? "alert" : "status"}>
            <span className="saved-dot" />
            {saveLabel}
          </span>
        </div>
        {toast}
        <input ref={fileInput} className="sr-only" type="file" accept=".csv,text/csv" aria-label="Upload bank statement CSV" data-testid="csv-upload-input" onChange={(event) => void readFile(event)} />
        <NextStep stage={stage} mustFix={mustFix} missingEvidence={missingEvidence} busy={busy} onUpload={upload} onReview={reviewNow} onExport={() => { scrollTo("export"); }} />

        <Section id="company" title="Company" step={stage === "company" ? "Step 1 — required first" : "Step 1"} text="Your CAC profile and tax year. These shape the checks — nothing is filed anywhere.">
          <CompanyForm profile={profile} onChange={changeProfile} />
        </Section>

        <Section id="transactions" title="Transactions" step="Step 2" text="Each statement row is sorted into a tax category. Confirm the category and evidence before you run the review.">
          <div className="panel">
            {"text" in importState ? (
              <p className={importState.kind === "failed" ? "app-error" : "app-notice"} role={importState.kind === "failed" ? "alert" : "status"}>{importState.text}</p>
            ) : null}
            {importState.kind === "mapping" ? (
              <MappingCard
                pending={importState.pending}
                onChange={(mapping) => { setImport({ ...importState, pending: { ...importState.pending, mapping } }); }}
                onConfirm={(preview) => {
                  rememberMapping({ fingerprint: preview.fingerprint, mapping: preview.mapping });
                  setImport(addStatement(preview));
                }}
                onCancel={() => { setImport(IDLE); }}
              />
            ) : null}
            {transactions.length > 0 ? (
              <TransactionTable transactions={transactions} search={search} focus={focus} busy={busy} onSearch={setSearch} onEdit={edit} onUpload={upload} onRemoveStatement={removeStatement} onClearAll={clearAll} />
            ) : (
              <EmptyTable profileReady={stage !== "company"} busy={busy} onUpload={upload} />
            )}
          </div>
        </Section>

        <Section id="review" title="What we found" step="Step 3" text="Errors, warnings and savings found in your statement. Open any item to see the transaction and the rule behind it.">
          <ReviewSection review={review} openFlags={openFlags} mustFix={mustFix} byId={byId} canRun={stage !== "company" && stage !== "upload"} onRun={reviewNow} onFocus={focusTransaction} onDecide={decideFlag} />
        </Section>

        <Section id="export" title="Export pack" step="Step 4" text="When the blocking items are cleared, hand a clean pack to your accountant.">
          <ExportPanel stage={stage} profile={profile} transactions={transactions} review={review} flags={flagsOf(review)} missingEvidence={missingEvidence} />
        </Section>
      </main>
    </div>
  );
}

interface ReviewSectionProps {
  review: ReviewState;
  openFlags: readonly Flag[];
  mustFix: number;
  byId: ReadonlyMap<string, Transaction>;
  canRun: boolean;
  onRun: () => void;
  onFocus: (transactionId: string) => void;
  onDecide: (flagId: string, decision: Decision) => void;
}

function ReviewSection({ review, openFlags, mustFix, byId, canRun, onRun, onFocus, onDecide }: ReviewSectionProps) {
  return (
    <>
          <div className="results-bar">
            <div className="results-meta">
              <div className="rm-title">Review results</div>
              <div className="rm-sub num">{reviewSummary(review, openFlags.length, mustFix)}</div>
            </div>
            <Button primary icon={<RefreshCw size={16} aria-hidden="true" />} disabled={!canRun} onClick={onRun}>
              {review.kind === "not_run" ? "Review and optimize" : "Review and optimize again"}
            </Button>
          </div>
          {review.kind === "stale" ? (
            <div className="stale-banner" role="alert">
              <TriangleAlert size={17} aria-hidden="true" />
              <p><strong>These results are out of date.</strong> You changed transactions or the profile after the last run — re-run the review before exporting the pack.</p>
            </div>
          ) : null}
          {review.kind === "not_run" ? (
            <Empty title="No review output yet" text="Load a statement, confirm classifications, then review and optimize." />
          ) : (
            <ErrorBoundary fallback={<Empty title="Couldn’t render the results" text="Re-run the review to rebuild this view." />}>
              <ReviewResults flags={openFlags} byId={byId} onFocus={onFocus} onDecide={onDecide} />
            </ErrorBoundary>
          )}
    </>
  );
}

function Section({ id, title, step, text, children }: { id: string; title: string; step: string; text: string; children: React.ReactNode }) {
  return (
    <section className="sec" id={id}>
      <div className="sec-head">
        {id === "company" ? <h1>{title}</h1> : <h3>{title}</h3>}
        <span className={clsx("sec-step", step.includes("required") && "req")}>{step}</span>
      </div>
      <p className="sec-desc">{text}</p>
      {children}
    </section>
  );
}

function Empty({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="empty-state">
      <div>
        <strong>{title}</strong>
        <p>{text}</p>
        {children}
      </div>
    </div>
  );
}

function EmptyTable({ profileReady, busy, onUpload }: { profileReady: boolean; busy: boolean; onUpload: () => void }) {
  return (
    <div className="panel-pad">
      {profileReady ? (
        <Empty title="No transactions loaded" text="Upload a bank-statement CSV to start. You can add more statements afterwards.">
          <div className="import-actions empty-import-actions">
            <Button primary disabled={busy} onClick={onUpload}>{busy ? "Importing…" : "Upload bank statement"}</Button>
          </div>
        </Empty>
      ) : (
        <Empty title="Complete company profile first" text="Enter the registered name, CAC/RC number and TIN before uploading a statement." />
      )}
    </div>
  );
}

function reviewSummary(review: ReviewState, open: number, mustFix: number): string {
  if (review.kind === "not_run") return "Load a statement to check it for tax issues and opportunities.";
  const status = open === 0 ? "All flags handled" : `${plural(open, "open flag")} · ${mustFix} must fix`;
  return review.kind === "stale" ? `${status} · changes pending rerun` : status;
}

type Tone = "saved" | "pending" | "idle" | "error";

function saveBadge(persistence: Persistence, hasWork: boolean, importFailed: boolean): [string, Tone] {
  if (persistence.kind === "restoring") return ["Loading saved work…", "idle"];
  // A failed save outranks everything: it's the one state where closing the tab loses work.
  if (persistence.save === "failed") return ["Couldn’t save — keep this tab open", "error"];
  if (importFailed) return ["Couldn’t import — nothing changed", "pending"];
  if (!hasWork) return ["No case loaded", "idle"];
  return persistence.save === "saving" ? ["Saving…", "pending"] : ["All changes saved", "saved"];
}

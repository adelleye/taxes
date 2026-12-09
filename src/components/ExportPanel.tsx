"use client";

import clsx from "clsx";
import { Check, CircleDashed, Download, FileCheck, Printer, X } from "lucide-react";
import { Button } from "@/components/Button";
import { plural, type Stage } from "@/components/progress";
import { renderTaxPackHtml } from "@/domain/export-html";
import type { Flag, Profile, ReviewState, Transaction } from "@/domain/model";
import { buildTaxPack } from "@/domain/summary";

type Check3 = "ok" | "no" | "pending";
const ICON: Record<Check3, typeof Check> = { ok: Check, no: X, pending: CircleDashed };
const BUTTON: Record<Stage, string> = {
  company: "Complete the company profile",
  upload: "Import a statement first",
  review: "Review and optimize first",
  rerun: "Re-run review to export",
  blocked: "Clear blockers to export",
  ready: "Download pack"
};

interface ExportProps {
  stage: Stage;
  profile: Profile;
  transactions: readonly Transaction[];
  review: ReviewState;
  flags: readonly Flag[];
  missingEvidence: number;
}

export function ExportPanel({ stage, profile, transactions, review, flags, missingEvidence }: ExportProps) {
  const count = transactions.length;
  const checks: readonly [Check3, string, string][] = [
    stage === "company" ? ["pending", "Company profile needed", "Name, RC and TIN are required."] : ["ok", "Company profile complete", "Name, RC and TIN are present."],
    count > 0 ? ["ok", `${plural(count, "transaction")} classified`, "Every imported row is included in the pack."] : ["pending", "No transactions imported", "Import a statement to start."],
    evidenceCheck(count, missingEvidence),
    [review.kind === "current" ? "ok" : "pending", { current: "Review trail included", stale: "Review needs rerun", not_run: "Review not run yet" }[review.kind], "Every flag carries its rule, evidence needed and your decision."]
  ];
  const pack = () => buildTaxPack(profile, transactions, flags);
  const name = `tax-pack-${new Date().toISOString().slice(0, 10)}`;

  return (
    <>
      <section className="panel panel-pad">
        <div className="checklist" role="list">
          {checks.map(([state, label, text]) => {
            const Icon = ICON[state];
            return (
              <div className="cl-row" role="listitem" key={label}>
                <span className={clsx("cl-icon", state)} aria-hidden="true"><Icon strokeWidth={3} /></span>
                <div>
                  <div className="cl-title">{label}</div>
                  <div className="cl-desc">{text}</div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="export-grid">
        <div className="ecard">
          <span className="ecard-icon" aria-hidden="true"><Printer size={20} /></span>
          <h4>Printable summary</h4>
          <p>A one-page recap of the profile, totals and every review flag. Open it to print or save as PDF.</p>
          <Button icon={<FileCheck size={16} aria-hidden="true" />} disabled={review.kind === "not_run"} onClick={() => { openHtml(renderTaxPackHtml(pack()), name); }}>
            Open summary
          </Button>
        </div>
        <div className="ecard">
          <span className="ecard-icon" aria-hidden="true"><Download size={20} /></span>
          <h4>Export JSON</h4>
          <p>The full structured pack: profile, transactions, totals, flags and decisions for accountant tools.</p>
          <Button primary icon={<Download size={16} aria-hidden="true" />} disabled={stage !== "ready"} onClick={() => { download(new Blob([JSON.stringify(pack(), null, 2)], { type: "application/json" }), `${name}.json`); }}>
            {BUTTON[stage]}
          </Button>
        </div>
      </div>
    </>
  );
}

function evidenceCheck(count: number, missing: number): [Check3, string, string] {
  if (count === 0) return ["pending", "Evidence review not started", "Import transactions before evidence can be checked."];
  if (missing === 0) return ["ok", "All expenses have evidence", "Receipts are attached or marked not applicable."];
  return ["no", `${plural(missing, "expense")} still ${missing === 1 ? "needs" : "need"} evidence`, "Attach receipts or mark evidence not applicable before accountant review."];
}

function download(blob: Blob, fileName: string): void {
  const href = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href, download: fileName });
  link.click();
  URL.revokeObjectURL(href);
}

/** Opens the summary in a tab to print; downloads it when pop-ups are blocked. */
function openHtml(html: string, name: string): void {
  const blob = new Blob([html], { type: "text/html" });
  const href = URL.createObjectURL(blob);
  if (window.open(href, "_blank")) {
    window.setTimeout(() => { URL.revokeObjectURL(href); }, 60_000);
    return;
  }
  URL.revokeObjectURL(href);
  download(blob, `${name}.html`);
}

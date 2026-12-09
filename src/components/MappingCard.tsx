"use client";

import { useMemo } from "react";
import { Button } from "@/components/Button";
import { plural } from "@/components/progress";
import { previewCsv, type ColumnMapping, type ImportPreview } from "@/domain/import/csv";
import { signedAmount } from "@/lib/format";

export interface PendingImport {
  csv: string;
  fileName: string;
  headers: string[];
  mapping: ColumnMapping;
}

type Ready = Extract<ImportPreview, { status: "ready" }>;
type Column = "date" | "description" | "balance" | "counterparty" | "reference";

const COLUMNS: readonly [Column, string, boolean][] = [
  ["date", "Date column", false],
  ["description", "Description/narration", false],
  ["balance", "Balance column", true],
  ["counterparty", "Customer / supplier column", true],
  ["reference", "Reference column", true]
];

const exact = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", minimumFractionDigits: 2 });

/** Lets the user say which column is which when we couldn't tell, previewing the result live. */
export function MappingCard({ pending, onChange, onConfirm, onCancel }: { pending: PendingImport; onChange: (mapping: ColumnMapping) => void; onConfirm: (preview: Ready) => void; onCancel: () => void }) {
  const { csv, fileName, headers, mapping } = pending;
  const preview = useMemo(() => previewCsv(csv, [], mapping), [csv, mapping]);
  const parsed = preview.status === "failed" ? { rows: [], issues: [], checks: [] } : preview.parsed;
  const select = (label: string, value: string, set: (value: string) => void, optional: boolean) => (
    <label key={label}>
      <span className="field-label">{label}</span>
      <select className="input" value={value} onChange={(event) => { set(event.target.value); }}>
        <option value="">{optional ? "Not mapped" : "Choose column"}</option>
        {headers.filter(Boolean).map((header) => <option key={header} value={header}>{header}</option>)}
      </select>
    </label>
  );
  const { amount } = mapping;
  const column = ([key, label, optional]: (typeof COLUMNS)[number]) => select(label, mapping[key], (value) => { onChange({ ...mapping, [key]: value }); }, optional);

  return (
    <div className="mapping-card">
      <div className="mapping-head">
        <div>
          <h4>Confirm statement columns</h4>
          <p>We found a bank statement, but need you to confirm how its columns map to transactions.</p>
        </div>
        <span className="mapping-file">{fileName}</span>
      </div>

      <div className="mapping-grid">
        {COLUMNS.filter(([, , optional]) => !optional).map(column)}
        <label>
          <span className="field-label">Amount columns</span>
          <select className="input" value={amount.kind} onChange={(event) => { onChange({ ...mapping, amount: event.target.value === "signed" ? { kind: "signed", column: "" } : { kind: "split", out: "", in: "" } }); }}>
            <option value="split">Money out + money in (debit/credit)</option>
            <option value="signed">One signed amount</option>
          </select>
        </label>
        {amount.kind === "signed"
          ? select("Amount column", amount.column, (column) => { onChange({ ...mapping, amount: { ...amount, column } }); }, false)
          : [
              select("Money out (debit) column", amount.out, (out) => { onChange({ ...mapping, amount: { ...amount, out } }); }, false),
              select("Money in (credit) column", amount.in, (value) => { onChange({ ...mapping, amount: { ...amount, in: value } }); }, false)
            ]}
        <label>
          <span className="field-label">Date order</span>
          <select className="input" value={mapping.monthFirst ? "mdy" : "dmy"} onChange={(event) => { onChange({ ...mapping, monthFirst: event.target.value === "mdy" }); }}>
            <option value="dmy">Day first (DD/MM/YYYY)</option>
            <option value="mdy">Month first (MM/DD/YYYY)</option>
          </select>
        </label>
        {COLUMNS.filter(([, , optional]) => optional).map(column)}
      </div>

      <div className="mapping-summary">
        <span>{plural(parsed.rows.length, "row")} detected · {plural(parsed.issues.length, "row")} skipped</span>
        {preview.status === "ready" ? null : <span>{preview.message}</span>}
      </div>

      <div className="mapping-preview">
        {parsed.rows.length > 0 ? (
          <table>
            <thead>
              <tr><th>Date</th><th>Description</th><th className="right">Amount</th><th className="right">Balance</th></tr>
            </thead>
            <tbody>
              {parsed.rows.slice(0, 10).map((row) => (
                <tr key={row.rowNumber}>
                  <td className="num">{row.date}</td>
                  <td>{row.description}</td>
                  <td className={row.debit > 0 ? "right neg num" : "right num"}>{exact.format(signedAmount(row))}</td>
                  <td className="right num">{row.balance ? exact.format(row.balance) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <div className="mapping-empty">No preview rows yet.</div>}
      </div>

      {parsed.issues.length > 0 ? (
        <ul className="mapping-issues">
          {parsed.issues.slice(0, 4).map((issue) => <li key={issue.row}>Row {issue.row}: {issue.message}</li>)}
        </ul>
      ) : null}

      <div className="mapping-actions">
        <Button primary disabled={preview.status !== "ready"} onClick={() => { if (preview.status === "ready") onConfirm(preview); }}>Import statement</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

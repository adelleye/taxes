import type { ReviewState } from "@/domain/model";

/** Where the user is in the flow, derived from the data — never stored. */
export type Stage = "company" | "upload" | "review" | "rerun" | "blocked" | "ready";

export interface Progress {
  profileReady: boolean;
  transactionCount: number;
  review: ReviewState["kind"];
  mustFix: number;
  missingEvidence: number;
}

export function stageOf(p: Progress): Stage {
  if (!p.profileReady) return "company";
  if (p.transactionCount === 0) return "upload";
  if (p.review === "not_run") return "review";
  if (p.review === "stale") return "rerun";
  return p.mustFix + p.missingEvidence > 0 ? "blocked" : "ready";
}

export const SECTIONS = [
  { id: "company", label: "Company" },
  { id: "transactions", label: "Transactions" },
  { id: "review", label: "What we found" },
  { id: "export", label: "Export pack" }
] as const;

/** Index into SECTIONS of the section the user should work in next. */
export const STEP: Record<Stage, number> = { company: 0, upload: 1, review: 1, rerun: 2, blocked: 2, ready: 3 };

export const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? "" : "s"}`;

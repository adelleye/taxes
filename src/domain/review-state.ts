import type { ReviewOutput, TaxCase } from "@/domain/types";

/**
 * Where the review stands relative to the data it was run on. One value
 * instead of `review | null` + an `isStale` flag, so "stale but no review"
 * can't be represented and staleness travels with the output it describes.
 */
export type ReviewState =
  | { kind: "not_run" }
  | { kind: "current"; output: ReviewOutput }
  | { kind: "stale"; output: ReviewOutput };

export const REVIEW_NOT_RUN: ReviewState = { kind: "not_run" };

export function reviewCompleted(output: ReviewOutput): ReviewState {
  return { kind: "current", output };
}

/** Inputs changed after the run: keep the output (and its decisions), flag it out of date. */
export function markReviewStale(state: ReviewState): ReviewState {
  return state.kind === "current" ? { kind: "stale", output: state.output } : state;
}

/** Applies an edit to the output without changing whether it is current. */
export function updateReviewOutput(
  state: ReviewState,
  update: (output: ReviewOutput) => ReviewOutput
): ReviewState {
  return state.kind === "not_run" ? state : { kind: state.kind, output: update(state.output) };
}

export function reviewOutputOf(state: ReviewState): ReviewOutput | null {
  return state.kind === "not_run" ? null : state.output;
}

/** Storage keeps `review` + `reviewStale`; this is the only place they are recombined. */
export function reviewStateFromSaved(review: ReviewOutput | null, reviewStale: boolean): ReviewState {
  if (!review) {
    return REVIEW_NOT_RUN;
  }

  return reviewStale ? { kind: "stale", output: review } : { kind: "current", output: review };
}

/**
 * `TaxCase.status` is a projection of the workspace, never set by hand —
 * hand-set copies drifted (e.g. "reviewed" survived removing the statement
 * the review was run on).
 */
export function deriveCaseStatus(reviewState: ReviewState, transactionCount: number): TaxCase["status"] {
  if (transactionCount === 0) {
    return "setup";
  }

  return reviewState.kind === "current" ? "reviewed" : "transactions_imported";
}

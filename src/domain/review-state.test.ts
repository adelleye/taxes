import { describe, expect, it } from "vitest";
import {
  deriveCaseStatus,
  markReviewStale,
  REVIEW_NOT_RUN,
  reviewCompleted,
  reviewOutputOf,
  reviewStateFromSaved,
  updateReviewOutput
} from "@/domain/review-state";
import { applySuggestionDecision } from "@/domain/review-decisions";
import { buildReviewedSeedFixture } from "@/domain/test-fixtures";

describe("review state", () => {
  it("goes stale on edits only once a review has run", () => {
    const { review } = buildReviewedSeedFixture();

    expect(markReviewStale(REVIEW_NOT_RUN)).toBe(REVIEW_NOT_RUN);
    expect(markReviewStale(reviewCompleted(review))).toEqual({ kind: "stale", output: review });

    const stale = markReviewStale(reviewCompleted(review));
    expect(markReviewStale(stale)).toBe(stale);
  });

  it("keeps decisions made on a stale review without making it current", () => {
    const { review } = buildReviewedSeedFixture();
    const target = review.errors[0];
    const stale = markReviewStale(reviewCompleted(review));

    const next = updateReviewOutput(stale, (output) =>
      applySuggestionDecision(output, target.id, "accepted")
    );

    expect(next.kind).toBe("stale");
    expect(reviewOutputOf(next)?.errors[0]).toMatchObject({ id: target.id, userDecision: "accepted" });
    expect(updateReviewOutput(REVIEW_NOT_RUN, () => review)).toBe(REVIEW_NOT_RUN);
  });

  it("round-trips through the saved review + staleness pair", () => {
    const { review } = buildReviewedSeedFixture();

    expect(reviewStateFromSaved(null, true)).toEqual(REVIEW_NOT_RUN);
    expect(reviewStateFromSaved(review, false)).toEqual({ kind: "current", output: review });
    expect(reviewStateFromSaved(review, true)).toEqual({ kind: "stale", output: review });
  });

  it("derives the case status instead of trusting a stored copy", () => {
    const { review } = buildReviewedSeedFixture();

    expect(deriveCaseStatus(reviewCompleted(review), 0)).toBe("setup");
    expect(deriveCaseStatus(REVIEW_NOT_RUN, 3)).toBe("transactions_imported");
    expect(deriveCaseStatus(markReviewStale(reviewCompleted(review)), 3)).toBe("transactions_imported");
    expect(deriveCaseStatus(reviewCompleted(review), 3)).toBe("reviewed");
  });
});

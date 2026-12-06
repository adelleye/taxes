import { beforeEach, describe, expect, it } from "vitest";
import { markReviewStale, REVIEW_NOT_RUN, reviewCompleted } from "@/domain/review-state";
import { buildReviewedSeedFixture } from "@/domain/test-fixtures";
import { loadWorkspace, saveWorkspace } from "@/lib/workspace-storage";

const STORAGE_KEY = "nigeria-tax-workbench-current-v2";

function installMemoryStorage() {
  const store = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    }
  } as Storage;
}

describe("workspace storage", () => {
  beforeEach(installMemoryStorage);

  it("keeps a stale review stale across a reload, so it can't be exported unchecked", () => {
    const { taxCase, transactions, review } = buildReviewedSeedFixture();

    saveWorkspace({ taxCase, transactions, reviewState: markReviewStale(reviewCompleted(review)) });

    expect(loadWorkspace()?.reviewState).toEqual({ kind: "stale", output: review });
  });

  it("restores current and not-run reviews as they were saved", () => {
    const { taxCase, transactions, review } = buildReviewedSeedFixture();

    saveWorkspace({ taxCase, transactions, reviewState: reviewCompleted(review) });
    expect(loadWorkspace()?.reviewState.kind).toBe("current");

    saveWorkspace({ taxCase, transactions, reviewState: REVIEW_NOT_RUN });
    expect(loadWorkspace()?.reviewState).toEqual(REVIEW_NOT_RUN);
  });

  it("treats a review saved before staleness was recorded as stale", () => {
    const { taxCase, transactions, review } = buildReviewedSeedFixture();

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ taxCase, transactions, review }));

    expect(loadWorkspace()?.reviewState.kind).toBe("stale");
  });
});

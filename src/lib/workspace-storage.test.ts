import { describe, expect, it } from "vitest";
import { markReviewStale, REVIEW_NOT_RUN, reviewCompleted } from "@/domain/review-state";
import { buildReviewedSeedFixture } from "@/domain/test-fixtures";
import { createWorkspaceStorage, type WorkspaceBackend } from "@/lib/workspace-storage";

const LEGACY_KEY = "nigeria-tax-workbench-current-v2";

// Values go through structuredClone, like IndexedDB, so nothing is shared by reference.
function memoryBackend(options: { failWrites?: boolean } = {}) {
  const store = new Map<string, unknown>();
  const backend: WorkspaceBackend = {
    get: async (key) => (store.has(key) ? structuredClone(store.get(key)) : undefined),
    put: async (key, value) => {
      if (options.failWrites) {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      store.set(key, structuredClone(value));
    },
    delete: async (key) => void store.delete(key)
  };
  return { backend, store };
}

function memoryLegacyStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    removeItem: (key: string) => void items.delete(key)
  };
}

describe("workspace storage", () => {
  it("keeps a stale review stale across a reload, so it can't be exported unchecked", async () => {
    const { taxCase, transactions, review } = buildReviewedSeedFixture();
    const storage = createWorkspaceStorage(memoryBackend().backend, memoryLegacyStorage());

    await storage.save({ taxCase, transactions, reviewState: markReviewStale(reviewCompleted(review)) });

    expect((await storage.load())?.reviewState).toEqual({ kind: "stale", output: review });
  });

  it("restores current and not-run reviews as they were saved, and clears", async () => {
    const { taxCase, transactions, review } = buildReviewedSeedFixture();
    const storage = createWorkspaceStorage(memoryBackend().backend, memoryLegacyStorage());

    await storage.save({ taxCase, transactions, reviewState: reviewCompleted(review) });
    expect((await storage.load())?.reviewState.kind).toBe("current");

    await storage.save({ taxCase, transactions, reviewState: REVIEW_NOT_RUN });
    expect((await storage.load())?.reviewState).toEqual(REVIEW_NOT_RUN);

    await storage.clear();
    expect(await storage.load()).toBeNull();
  });

  it("moves a localStorage workspace into the new store once, then drops the old copy", async () => {
    const { taxCase, transactions, review } = buildReviewedSeedFixture();
    const { backend, store } = memoryBackend();
    const legacy = memoryLegacyStorage({
      [LEGACY_KEY]: JSON.stringify({ taxCase, transactions, review, reviewStale: false })
    });
    const storage = createWorkspaceStorage(backend, legacy);

    const loaded = await storage.load();

    expect(loaded?.transactions).toHaveLength(transactions.length);
    expect(loaded?.reviewState.kind).toBe("current");
    expect(store.size).toBe(1);
    expect(legacy.items.has(LEGACY_KEY)).toBe(false);
  });

  it("treats a legacy review saved before staleness was recorded as stale", async () => {
    const { taxCase, transactions, review } = buildReviewedSeedFixture();
    const legacy = memoryLegacyStorage({ [LEGACY_KEY]: JSON.stringify({ taxCase, transactions, review }) });
    const storage = createWorkspaceStorage(memoryBackend().backend, legacy);

    expect((await storage.load())?.reviewState.kind).toBe("stale");
  });

  it("keeps the legacy copy, and still opens it, when the new store refuses the move", async () => {
    const { taxCase, transactions, review } = buildReviewedSeedFixture();
    const legacy = memoryLegacyStorage({
      [LEGACY_KEY]: JSON.stringify({ taxCase, transactions, review, reviewStale: false })
    });
    const storage = createWorkspaceStorage(memoryBackend({ failWrites: true }).backend, legacy);

    expect((await storage.load())?.transactions).toHaveLength(transactions.length);
    expect(legacy.items.has(LEGACY_KEY)).toBe(true);
  });

  it("ignores unreadable legacy data instead of throwing", async () => {
    const legacy = memoryLegacyStorage({ [LEGACY_KEY]: "{not json" });
    const storage = createWorkspaceStorage(memoryBackend().backend, legacy);

    expect(await storage.load()).toBeNull();
    expect(legacy.items.has(LEGACY_KEY)).toBe(false);
  });

  it("prefers the new store over a leftover legacy copy", async () => {
    const { taxCase, transactions } = buildReviewedSeedFixture();
    const { backend } = memoryBackend();
    const legacy = memoryLegacyStorage({ [LEGACY_KEY]: "{}" });
    const storage = createWorkspaceStorage(backend, legacy);

    await storage.save({ taxCase, transactions: transactions.slice(0, 2), reviewState: REVIEW_NOT_RUN });

    expect((await storage.load())?.transactions).toHaveLength(2);
  });
});

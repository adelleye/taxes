import { describe, expect, it } from "vitest";
import type { Workspace } from "@/domain/model";
import { markStale } from "@/domain/rules";
import { reviewedSeed, SAMPLE_PROFILE } from "@/domain/test-fixtures";
import { workspaceStore, type Backend } from "@/lib/storage";

// Values go through structuredClone, like IndexedDB, so nothing is shared by reference.
function memory(): Backend & { store: Map<string, unknown> } {
  const store = new Map<string, unknown>();
  return {
    store,
    get: (key) => Promise.resolve(structuredClone(store.get(key))),
    put: (key, value) => Promise.resolve(void store.set(key, structuredClone(value))),
    delete: (key) => Promise.resolve(void store.delete(key))
  };
}

const seed = (): Workspace => {
  const { transactions, flags } = reviewedSeed();
  return { profile: SAMPLE_PROFILE, transactions, review: { kind: "current", flags } };
};

describe("workspace storage", () => {
  it("round-trips a workspace, stale review included", async () => {
    const storage = workspaceStore(memory());
    const workspace = { ...seed(), review: markStale(seed().review) };

    await storage.save(workspace);

    expect(await storage.load()).toEqual(workspace);
  });

  it("clears when saving nothing", async () => {
    const backend = memory();
    const storage = workspaceStore(backend);

    await storage.save(seed());
    await storage.save(null);

    expect(backend.store.size).toBe(0);
    expect(await storage.load()).toBeNull();
  });

  it("ignores a saved copy it can't read instead of throwing", async () => {
    const backend = memory();
    await backend.put("workspace-v3", { profile: {}, transactions: "nope" });

    expect(await workspaceStore(backend).load()).toBeNull();
  });

  it("refuses to save an invalid workspace", async () => {
    await expect(workspaceStore(memory()).save({ ...seed(), transactions: [] })).rejects.toThrow();
  });
});

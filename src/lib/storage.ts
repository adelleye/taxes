"use client";

import { z } from "zod";
import { SavedMappingSchema, type SavedMapping } from "@/domain/import/csv";
import { WorkspaceSchema, type Workspace } from "@/domain/model";

/** The async key-value store behind the workspace; IndexedDB in the app, a Map in tests. */
export interface Backend {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

// v3: flat flags and typed rules. Older saves don't parse and are dropped;
// the user re-imports once rather than seeing numbers from an older model.
const WORKSPACE_KEY = "workspace-v3";

export function workspaceStore(backend: Backend) {
  return {
    async load(): Promise<Workspace | null> {
      const parsed = WorkspaceSchema.safeParse(await backend.get(WORKSPACE_KEY));
      return parsed.success ? parsed.data : null;
    },
    async save(workspace: Workspace | null): Promise<void> {
      await (workspace ? backend.put(WORKSPACE_KEY, WorkspaceSchema.parse(workspace)) : backend.delete(WORKSPACE_KEY));
    }
  };
}

// IndexedDB, not localStorage: localStorage caps out near 5 MB (~7,000 rows)
// and overflowing it threw inside a React effect, taking the page down.
let database: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("nigeria-tax-workbench", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("workspace");
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("IndexedDB is unavailable."));
    };
  }).catch((error: unknown) => {
    database = null; // let the next call retry instead of caching the failure
    throw error;
  });
  return database;
}

async function run(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest): Promise<unknown> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("workspace", mode);
    const request = operation(transaction.objectStore("workspace"));
    // Resolve on commit: a write isn't durable (and can still hit quota) until then.
    transaction.oncomplete = () => {
      resolve(request.result);
    };
    transaction.onerror = transaction.onabort = () => {
      reject(transaction.error ?? new Error("Workspace storage failed."));
    };
  });
}

export const browserWorkspace = workspaceStore({
  get: (key) => run("readonly", (store) => store.get(key)),
  put: async (key, value) => {
    await run("readwrite", (store) => store.put(value, key));
  },
  delete: async (key) => {
    await run("readwrite", (store) => store.delete(key));
  }
});

// Confirmed column mappings are a few KB and read mid-upload: localStorage.
const MAPPINGS_KEY = "nigeria-tax-workbench-mappings-v3";

export function loadMappings(): SavedMapping[] {
  try {
    return z.array(SavedMappingSchema).parse(JSON.parse(localStorage.getItem(MAPPINGS_KEY) ?? "[]"));
  } catch {
    return [];
  }
}

export function rememberMapping(saved: SavedMapping): void {
  const others = loadMappings().filter((m) => m.fingerprint !== saved.fingerprint);
  localStorage.setItem(MAPPINGS_KEY, JSON.stringify([saved, ...others].slice(0, 20)));
}

"use client";

import { z } from "zod";
import type { SavedColumnMapping } from "@/domain/import/csv";
import { reviewOutputOf, reviewStateFromSaved, type ReviewState } from "@/domain/review-state";
import { ReviewOutputSchema, TaxCaseSchema, TransactionSchema } from "@/domain/schemas";
import type { TaxCase, Transaction } from "@/domain/types";

// The workspace lives in IndexedDB. localStorage caps out around 5 MB — about
// 7,000 statement rows — and overflowing it threw inside a React effect, which
// took the whole page down. IndexedDB allows hundreds of MB and stores the
// object as-is (structured clone), so there is no JSON round-trip either.
const DB_NAME = "nigeria-tax-workbench";
const DB_VERSION = 1;
const WORKSPACE_STORE = "workspace";
// v2: NTA 2025 model (fixedAssetsUnder250m, Development Levy fields). Old
// saved workspaces hold estimates from the pre-levy model — re-importing is
// safer than showing stale numbers, so the key is versioned instead of migrated.
const WORKSPACE_KEY = "current-v2";

// Where the workspace lived before IndexedDB; read once, moved, then removed.
const LEGACY_STORAGE_KEY = "nigeria-tax-workbench-current-v2";
// Column mappings are a few KB and read synchronously mid-upload: they stay
// in localStorage.
const COLUMN_MAPPINGS_KEY = "nigeria-tax-workbench-column-mappings";

const SavedWorkspaceSchema = z.object({
  taxCase: TaxCaseSchema,
  transactions: z.array(TransactionSchema).min(1),
  review: ReviewOutputSchema.nullable(),
  // Absent in saves written before staleness was persisted. Those can't say
  // whether edits followed the last run, so a saved review loads as stale —
  // one extra re-run beats exporting results that no longer match the data.
  reviewStale: z.boolean().optional()
});

export interface SavedWorkspace {
  taxCase: TaxCase;
  transactions: Transaction[];
  reviewState: ReviewState;
}

/** The async key-value store behind the workspace; IndexedDB in the app. */
export interface WorkspaceBackend {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

type LegacyStorage = Pick<Storage, "getItem" | "removeItem">;

export interface WorkspaceStorage {
  load(): Promise<SavedWorkspace | null>;
  save(workspace: SavedWorkspace): Promise<void>;
  clear(): Promise<void>;
}

export function createWorkspaceStorage(backend: WorkspaceBackend, legacy: LegacyStorage): WorkspaceStorage {
  const save = async ({ taxCase, transactions, reviewState }: SavedWorkspace) => {
    const stored = SavedWorkspaceSchema.parse({
      taxCase,
      transactions,
      review: reviewOutputOf(reviewState),
      reviewStale: reviewState.kind === "stale"
    });

    await backend.put(WORKSPACE_KEY, stored);
  };

  const migrateLegacyWorkspace = async (): Promise<SavedWorkspace | null> => {
    const raw = legacy.getItem(LEGACY_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const workspace = toSavedWorkspace(safeJsonParse(raw));
    if (workspace) {
      try {
        await save(workspace);
      } catch {
        // The new store refused the copy: keep the old one so nothing is
        // lost, and still open the work — the next visit retries the move.
        return workspace;
      }
    }
    legacy.removeItem(LEGACY_STORAGE_KEY);
    return workspace;
  };

  return {
    async load() {
      const stored = await backend.get(WORKSPACE_KEY);
      return stored === undefined ? migrateLegacyWorkspace() : toSavedWorkspace(stored);
    },
    save,
    async clear() {
      await backend.delete(WORKSPACE_KEY);
    }
  };
}

const indexedDbBackend: WorkspaceBackend = {
  get: (key) => withStore("readonly", (store) => store.get(key)),
  put: async (key, value) => {
    await withStore("readwrite", (store) => store.put(value, key));
  },
  delete: async (key) => {
    await withStore("readwrite", (store) => store.delete(key));
  }
};

let browserStorage: WorkspaceStorage | null = null;

function workspaceStorage(): WorkspaceStorage {
  browserStorage ??= createWorkspaceStorage(indexedDbBackend, localStorage);
  return browserStorage;
}

export const loadWorkspace = () => workspaceStorage().load();
export const saveWorkspace = (workspace: SavedWorkspace) => workspaceStorage().save(workspace);
export const clearWorkspace = () => workspaceStorage().clear();

function toSavedWorkspace(value: unknown): SavedWorkspace | null {
  const parsed = SavedWorkspaceSchema.safeParse(value);
  if (!parsed.success) {
    return null;
  }

  const { taxCase, transactions, review, reviewStale } = parsed.data;
  return {
    taxCase,
    transactions,
    reviewState: reviewStateFromSaved(review, reviewStale ?? true)
  };
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  databasePromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(WORKSPACE_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    // Let the next call try again rather than caching the failure forever.
    databasePromise = null;
    throw error;
  });

  return databasePromise;
}

async function withStore<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const database = await openDatabase();

  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(WORKSPACE_STORE, mode);
    const request = operation(transaction.objectStore(WORKSPACE_STORE));
    // Resolve on commit, not on request success: a write isn't durable (and
    // can still fail on quota) until the transaction completes.
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error ?? request.error);
    transaction.onabort = () => reject(transaction.error ?? new Error("Workspace save was aborted."));
  });
}

export function loadSavedColumnMappings(): SavedColumnMapping[] {
  const raw = localStorage.getItem(COLUMN_MAPPINGS_KEY);
  if (!raw) {
    return [];
  }

  const parsed = SavedColumnMappingListSchema.safeParse(safeJsonParse(raw));
  return parsed.success ? parsed.data : [];
}

export function saveColumnMapping(mapping: SavedColumnMapping) {
  const mappings = loadSavedColumnMappings();
  const nextMappings = [
    mapping,
    ...mappings.filter((saved) => saved.fingerprint !== mapping.fingerprint)
  ].slice(0, 20);

  localStorage.setItem(COLUMN_MAPPINGS_KEY, JSON.stringify(SavedColumnMappingListSchema.parse(nextMappings)));
}

const ColumnMappingSchema = z.object({
  date: z.string().min(1),
  description: z.string().min(1),
  debit: z.string().optional(),
  credit: z.string().optional(),
  amount: z.string().optional(),
  moneyIn: z.string().optional(),
  moneyOut: z.string().optional(),
  balance: z.string().optional(),
  counterparty: z.string().optional(),
  sourceAccount: z.string().optional(),
  reference: z.string().optional(),
  dateFormat: z.enum(["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD", "DD-MM-YYYY", "unknown"]).optional(),
  amountMode: z.enum(["debit_credit_columns", "signed_amount", "money_in_money_out"])
});

const SavedColumnMappingListSchema = z.array(
  z.object({
    fingerprint: z.string().min(1),
    label: z.string().optional(),
    mapping: ColumnMappingSchema,
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    confirmedByUser: z.boolean()
  })
);

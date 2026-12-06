"use client";

import { useEffect, useRef, useState } from "react";
import { WorkspaceSaver, type SaveStatus } from "@/lib/workspace-saver";
import { clearWorkspace, loadWorkspace, saveWorkspace, type SavedWorkspace } from "@/lib/workspace-storage";

const SAVE_DELAY_MS = 400;
const SAVE_MAX_WAIT_MS = 2000;

export type PersistenceState = { kind: "hydrating" } | { kind: "ready"; save: SaveStatus };

/**
 * Restores the saved workspace once, then keeps storage in step with
 * `snapshot` (null = nothing worth keeping, so the saved copy is removed).
 * Nothing is written until the restore finishes: writing earlier would
 * clear the saved copy before it had been read.
 */
export function useWorkspacePersistence(
  snapshot: SavedWorkspace | null,
  onRestore: (workspace: SavedWorkspace) => void
): PersistenceState {
  const [state, setState] = useState<PersistenceState>({ kind: "hydrating" });
  const saverRef = useRef<WorkspaceSaver<SavedWorkspace | null> | null>(null);
  const onRestoreRef = useRef(onRestore);
  // The first snapshot after restoring is the restored data itself — already saved.
  const baselineSnapshotRef = useRef<{ snapshot: SavedWorkspace | null } | null>(null);

  useEffect(() => {
    onRestoreRef.current = onRestore;
  });

  useEffect(() => {
    let cancelled = false;
    const saver = new WorkspaceSaver<SavedWorkspace | null>({
      write: (next) => (next ? saveWorkspace(next) : clearWorkspace()),
      onStatusChange: (save) => {
        if (!cancelled) {
          setState({ kind: "ready", save });
        }
      },
      delayMs: SAVE_DELAY_MS,
      maxWaitMs: SAVE_MAX_WAIT_MS
    });
    saverRef.current = saver;

    loadWorkspace()
      .catch((error: unknown) => {
        console.error("Couldn’t restore the saved workspace:", error);
        return null;
      })
      .then((workspace) => {
        if (cancelled) {
          return;
        }

        if (workspace) {
          onRestoreRef.current(workspace);
        }
        setState({ kind: "ready", save: "saved" });
      });

    // Closing the tab inside the debounce window would drop the last edit:
    // write now, and ask the browser to hold the tab while anything is unsaved.
    const flushNow = () => void saver.flush();
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") {
        flushNow();
      }
    };
    const warnIfUnsaved = (event: BeforeUnloadEvent) => {
      if (saver.currentStatus !== "saved") {
        flushNow();
        event.preventDefault();
        event.returnValue = "";
      }
    };

    window.addEventListener("pagehide", flushNow);
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("beforeunload", warnIfUnsaved);

    return () => {
      cancelled = true;
      window.removeEventListener("pagehide", flushNow);
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("beforeunload", warnIfUnsaved);
      void saver.flush();
      saver.dispose();
      saverRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (state.kind === "hydrating") {
      return;
    }

    if (!baselineSnapshotRef.current) {
      baselineSnapshotRef.current = { snapshot };
      return;
    }

    if (baselineSnapshotRef.current.snapshot === snapshot) {
      return;
    }

    baselineSnapshotRef.current = { snapshot };
    saverRef.current?.schedule(snapshot);
  }, [snapshot, state.kind]);

  return state;
}

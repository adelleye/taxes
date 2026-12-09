"use client";

import { useEffect, useRef, useState } from "react";
import type { Workspace } from "@/domain/model";
import { browserWorkspace } from "@/lib/storage";
import { WorkspaceSaver, type SaveStatus } from "@/lib/workspace-saver";

export type Persistence = { kind: "restoring" } | { kind: "ready"; save: SaveStatus };

/**
 * Restores the saved workspace once, then keeps storage in step with
 * `snapshot` (null removes the saved copy). Nothing is written until the
 * restore finishes: writing earlier would wipe the copy before it was read.
 */
export function useWorkspacePersistence(snapshot: Workspace | null, onRestore: (workspace: Workspace) => void): Persistence {
  const [state, setState] = useState<Persistence>({ kind: "restoring" });
  const saver = useRef<WorkspaceSaver<Workspace | null> | null>(null);
  const restore = useRef(onRestore);
  // The first snapshot after restoring is the restored data itself — already saved.
  const lastSeen = useRef<{ snapshot: Workspace | null } | null>(null);

  useEffect(() => {
    restore.current = onRestore;
  });

  useEffect(() => {
    let live = true;
    const current = new WorkspaceSaver<Workspace | null>({
      write: (next) => browserWorkspace.save(next),
      onStatusChange: (save) => {
        if (live) setState({ kind: "ready", save });
      },
      delayMs: 400,
      maxWaitMs: 2000
    });
    saver.current = current;

    void browserWorkspace
      .load()
      .catch((error: unknown) => {
        console.error("Couldn’t restore the saved workspace:", error);
        return null;
      })
      .then((workspace) => {
        if (!live) return;
        if (workspace) restore.current(workspace);
        setState({ kind: "ready", save: "saved" });
      });

    // Closing the tab inside the debounce window would drop the last edit:
    // write now, and ask the browser to hold the tab while anything is unsaved.
    const flush = () => void current.flush();
    const flushWhenHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const warnIfUnsaved = (event: BeforeUnloadEvent) => {
      if (current.currentStatus === "saved") return;
      flush();
      event.preventDefault();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("beforeunload", warnIfUnsaved);
    return () => {
      live = false;
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("beforeunload", warnIfUnsaved);
      flush();
      current.dispose();
    };
  }, []);

  useEffect(() => {
    if (state.kind === "restoring" || lastSeen.current?.snapshot === snapshot) return;
    const first = lastSeen.current === null;
    lastSeen.current = { snapshot };
    if (!first) saver.current?.schedule(snapshot);
  }, [snapshot, state.kind]);

  return state;
}

import clsx from "clsx";
import type { ReactNode } from "react";

export interface SaveIndicatorState {
  label: string;
  tone: "saved" | "pending" | "idle" | "error";
}

interface AppShellProps {
  /** Left column content: brand, section nav, progress, tax card, pack checks. */
  sidebar: ReactNode;
  saveState?: SaveIndicatorState;
  children: ReactNode;
}

export function AppShell({ sidebar, saveState, children }: AppShellProps) {
  return (
    <div className="shell">
      <aside className="side" aria-label="Workbench navigation">
        {sidebar}
      </aside>
      <main className="main">
        <div className="topbar">
          {saveState ? (
            <span
              className={clsx("saved", `saved-${saveState.tone}`)}
              role={saveState.tone === "error" ? "alert" : "status"}
            >
              <span className="saved-dot" />
              {saveState.label}
            </span>
          ) : null}
        </div>
        {children}
      </main>
    </div>
  );
}

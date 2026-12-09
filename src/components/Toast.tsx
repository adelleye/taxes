"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

interface Toast {
  id: number;
  text: string;
  undo?: () => void;
}

/**
 * Transient confirmations float in a toast rather than an inline banner,
 * which would shift every row down mid-edit. Undoable ones stay longer.
 */
export function useToast(): [ReactNode, (text: string, undo?: () => void) => void] {
  const [toast, setToast] = useState<Toast | null>(null);
  const nextId = useRef(0);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => { setToast(null); }, toast.undo ? 8000 : 5000);
    return () => { window.clearTimeout(timer); };
  }, [toast]);

  const show = useCallback((text: string, undo?: () => void) => {
    nextId.current += 1;
    setToast({ id: nextId.current, text, ...(undo ? { undo } : {}) });
  }, []);

  const view = toast ? (
    <div key={toast.id} className="toast" role="status">
      {toast.text}
      {toast.undo ? <button type="button" className="toast-action" onClick={toast.undo}>Undo</button> : null}
    </div>
  ) : null;
  return [view, show];
}

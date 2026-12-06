import { useCallback, useInsertionEffect, useRef } from "react";

/**
 * A function whose identity never changes but which always runs the latest
 * render's logic. Handlers passed to memoized children (the transaction
 * table, the flag list) are recreated on every render; without a stable
 * identity, those children re-render on every keystroke anywhere in the app.
 * Only call the result from event handlers, never during render.
 */
export function useStableCallback<Args extends unknown[], Result>(
  callback: (...args: Args) => Result
): (...args: Args) => Result {
  const latest = useRef(callback);

  useInsertionEffect(() => {
    latest.current = callback;
  });

  return useCallback((...args: Args) => latest.current(...args), []);
}

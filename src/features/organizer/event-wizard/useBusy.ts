import { useCallback, useRef, useState } from 'react';

/** `[busy, run]` — run an async handler once at a time and expose its pending state for a button spinner. */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = useCallback(async (fn: () => unknown) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);
  return [busy, run] as const;
}

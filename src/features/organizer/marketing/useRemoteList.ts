import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { API_ENABLED, errorMessage } from '@/api';

/**
 * Runs a server sync (which writes into the organizer store) on every focus in API mode, with loading /
 * error state. Offline it does nothing and the screen keeps reading the local store.
 */
export function useRemoteSync<T>(load: () => Promise<T>, deps: unknown[], fallbackError = 'Could not load data') {
  const [loading, setLoading] = useState(API_ENABLED);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<T | undefined>();
  const loadRef = useRef(load);
  loadRef.current = load;

  const reload = useCallback(async () => {
    if (!API_ENABLED) return;
    setLoading(true);
    try {
      setResult(await loadRef.current());
      setError(undefined);
    } catch (e) {
      setError(errorMessage(e, fallbackError));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { enabled: API_ENABLED, loading, error, result, reload };
}

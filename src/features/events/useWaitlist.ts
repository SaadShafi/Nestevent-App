import { useCallback, useEffect, useState } from 'react';

import { API_ENABLED, errorMessage, isApiError } from '@/api';
import { waitlistRemote, type WaitlistEntry } from '@/api/ext/guest';
import { useAuthStore } from '@/store';

/**
 * GST-06 waitlist for one event (API mode only). `entry.status`: `waiting` (with `position`) or `offered`
 * (a place is held until `offerExpiresAt` — accept by checking out, or decline).
 */
export function useWaitlist(eventId: string | undefined, enabled = true) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const active = API_ENABLED && enabled && !!eventId && isAuthenticated;
  const [entry, setEntry] = useState<WaitlistEntry | null>(null);
  const [loading, setLoading] = useState(active);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!active || !eventId) return;
    try {
      setEntry(await waitlistRemote.mine(eventId));
    } catch {
      // Unknown state: show the join button; joining twice returns the existing entry or a clear error.
    } finally {
      setLoading(false);
    }
  }, [active, eventId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Returns an error message, or undefined on success. */
  const run = async (fn: () => Promise<unknown>, fallback: string): Promise<string | undefined> => {
    if (!eventId || busy) return undefined;
    setBusy(true);
    try {
      await fn();
      await refresh();
      return undefined;
    } catch (e) {
      if (isApiError(e) && e.status === 409) {
        await refresh();
        return undefined;
      }
      return errorMessage(e, fallback);
    } finally {
      setBusy(false);
    }
  };

  return {
    active,
    entry,
    loading,
    busy,
    refresh,
    join: (ticketTypeId?: string) => run(() => waitlistRemote.join(eventId!, ticketTypeId).then(setEntry), 'Could not join the waitlist'),
    leave: () => run(() => waitlistRemote.leave(eventId!).then(() => setEntry(null)), 'Could not leave the waitlist'),
    decline: () => run(() => waitlistRemote.decline(eventId!).then(() => setEntry(null)), 'Could not decline the offer'),
  };
}

import { useCallback, useEffect, useState } from 'react';

import { API_ENABLED, refreshEvent } from '@/api';

import type { ServerTicketState } from './ticketRules';

/**
 * API mode: refetch the full event (GET /events/:id — list endpoints can carry stale or face-value ticket prices,
 * or no ticket types at all) and keep each ticket type's server `status` (W3: `popular` / `sold_out` are computed
 * by the server) and K3 `waitlistEnabled`, which the shared event mapper doesn't carry.
 *
 * `ready` is false until that fetch settled, so screens can show a loader instead of prices from a cached list
 * row. A failed fetch still settles (`failed: true`) and the cached event is shown. Mock mode: always ready.
 */
export function useServerTicketStatesWithStatus(eventId: string | undefined) {
  const [states, setStates] = useState<Map<string, ServerTicketState>>(() => new Map());
  const [settled, setSettled] = useState<{ id: string; failed: boolean } | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!API_ENABLED || !eventId) return;
    let live = true;
    refreshEvent(eventId)
      .then((e) => {
        if (!live) return;
        setStates(new Map((e.ticketTypes ?? []).map((t) => [t.id, { status: t.status, waitlistEnabled: t.waitlistEnabled }])));
        setSettled({ id: eventId, failed: false });
      })
      .catch(() => live && setSettled({ id: eventId, failed: true }));
    return () => {
      live = false;
    };
  }, [eventId, nonce]);

  const retry = useCallback(() => setNonce((n) => n + 1), []);
  const ready = !API_ENABLED || !eventId || settled?.id === eventId;
  return { states, ready, failed: ready && !!settled?.failed && settled.id === eventId, retry };
}

/** Server ticket states only (see `useServerTicketStatesWithStatus`). Empty in mock mode. */
export function useServerTicketStates(eventId: string | undefined) {
  return useServerTicketStatesWithStatus(eventId).states;
}

import { useEffect, useState } from 'react';

import { API_ENABLED, refreshEvent } from '@/api';

import type { ServerTicketState } from './ticketRules';

/**
 * API mode: refetch the event and keep each ticket type's server `status` (W3: `popular` / `sold_out` are computed
 * by the server) and K3 `waitlistEnabled`, which the shared event mapper doesn't carry. Empty in mock mode.
 */
export function useServerTicketStates(eventId: string | undefined) {
  const [states, setStates] = useState<Map<string, ServerTicketState>>(() => new Map());

  useEffect(() => {
    if (!API_ENABLED || !eventId) return;
    let live = true;
    refreshEvent(eventId)
      .then((e) => live && setStates(new Map((e.ticketTypes ?? []).map((t) => [t.id, { status: t.status, waitlistEnabled: t.waitlistEnabled }]))))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [eventId]);

  return states;
}

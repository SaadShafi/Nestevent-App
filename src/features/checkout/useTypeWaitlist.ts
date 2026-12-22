import { useEffect, useState } from 'react';

import { API_ENABLED, errorMessage, isApiError } from '@/api';
import { waitlistRemote } from '@/api/ext/guest';
import { useToast } from '@/components/ui';
import type { TicketType } from '@/data/types';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { haptic } from '@/lib/haptics';

/**
 * Per-ticket-type waitlist (GST-06) for the Tickets list and Cart. API mode: my entry from
 * GET /events/:id/waitlist/me (X17: `null` when not on it) marks its type "On waitlist"; joining needs an account.
 */
export function useTypeWaitlist(eventId: string | undefined) {
  const toast = useToast();
  const requireAuth = useRequireAuth();
  const [waitlisted, setWaitlisted] = useState<string[]>([]);

  useEffect(() => {
    if (!API_ENABLED || !eventId) return;
    waitlistRemote
      .mine(eventId)
      .then((e) => e?.ticketTypeId && setWaitlisted((w) => (w.includes(e.ticketTypeId!) ? w : [...w, e.ticketTypeId!])))
      .catch(() => undefined);
  }, [eventId]);

  const join = async (tt: TicketType) => {
    if (!eventId) return;
    if (API_ENABLED) {
      try {
        // An offer holds a place for 48 h.
        await waitlistRemote.join(eventId, tt.id);
      } catch (e) {
        haptic.error();
        // K3: the host turned the waitlist off for this event or ticket type.
        toast(isApiError(e) && e.code === 'WAITLIST_DISABLED' ? `The waitlist for ${tt.name} is closed.` : errorMessage(e, 'Could not join the waitlist'), 'error');
        return;
      }
    }
    haptic.success();
    setWaitlisted((w) => [...w, tt.id]);
    toast(`You're on the waitlist for ${tt.name}. We'll let you know if spots open up.`, 'success');
  };

  return { waitlisted, join: (tt: TicketType) => requireAuth(() => void join(tt)) };
}

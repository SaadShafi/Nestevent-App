import { useCallback, useEffect, useState } from 'react';

import { isRemote, loadHostEvent, publishErrorMessage, reloadSetup, syncSetup } from '@/api/ext/organizerEvents';
import { useToast } from '@/components/ui';

/**
 * Ticket Validity screens edit the events store directly; in API mode this loads the host view of the event
 * and pushes the result with PUT /events/:id/ticket-validity (O4: hours → `durationMinutes`).
 * `push` resolves `false` after a toast when the server refused it (local state is reloaded).
 */
export function useValiditySync(eventId: string | undefined) {
  const toast = useToast();
  const remote = isRemote(eventId);
  const [loading, setLoading] = useState(remote);

  useEffect(() => {
    if (!isRemote(eventId)) return;
    let alive = true;
    loadHostEvent(eventId)
      .catch((e) => alive && toast(publishErrorMessage(e), 'error'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  const push = useCallback(async () => {
    if (!isRemote(eventId)) return true;
    try {
      await syncSetup(eventId, 'event');
      return true;
    } catch (e) {
      toast(publishErrorMessage(e), 'error');
      await reloadSetup(eventId, 'event').catch(() => undefined);
      return false;
    }
  }, [eventId, toast]);

  return { loading, push };
}

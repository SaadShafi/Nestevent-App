import { useCallback, useEffect, useRef, useState } from 'react';

import { API_ENABLED } from '@/api/config';
import { isApiError, type ApiError } from '@/api/errors';
import { isRemote, loadHostEvent, publishErrorMessage, reloadSetup, syncSetup, type SetupSource } from '@/api/ext/organizerEvents';
import { useToast } from '@/components/ui';
import type { CheckoutSettings, TicketGroup, TicketType } from '@/data/types';
import { useOrganizerStore } from '@/store';

import { useEventSetup as useLocalEventSetup } from '../shared/useEventSetup';

type SetupPatch = { ticketTypes?: TicketType[]; ticketGroups?: TicketGroup[]; checkout?: CheckoutSettings };
type PatchOpts = {
  /** Return true when the error was handled (no toast, no reload). */
  onError?: (e: ApiError) => boolean;
};

/**
 * `useEventSetup` + the API. Writes stay local-first (same store updates as mock mode), then — in API mode,
 * once the draft / event exists on the server — they are pushed with `syncSetup`. `patch` resolves to
 * `false` when the server refused the change (the local state is then reloaded from the server).
 * Mock mode: identical to the shared hook, `patch` resolves `true` immediately.
 */
export function useEventSetup(eventId?: string) {
  const base = useLocalEventSetup(eventId);
  const toast = useToast();
  const draftId = useOrganizerStore((s) => s.draft.id);
  const targetId = eventId ?? draftId;
  const source: SetupSource = eventId ? 'event' : 'draft';
  const remote = isRemote(targetId);
  const [loading, setLoading] = useState(API_ENABLED && !!eventId && isRemote(eventId) && !base.event);
  const [loadError, setLoadError] = useState<string | null>(null);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  // Live events: fetch the host view (face prices, rules, fees, questions, validity) when the screen opens.
  useEffect(() => {
    if (!eventId || !isRemote(eventId)) return;
    let alive = true;
    loadHostEvent(eventId)
      .then(() => alive && setLoadError(null))
      .catch((e) => alive && setLoadError(publishErrorMessage(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [eventId]);

  const push = useCallback(
    async (opts?: PatchOpts) => {
      if (!remote) return true;
      try {
        await syncSetup(targetId, source);
        return true;
      } catch (e) {
        const handled = isApiError(e) && opts?.onError?.(e);
        if (!handled) toastRef.current(publishErrorMessage(e), 'error');
        await reloadSetup(targetId, source).catch(() => undefined);
        return false;
      }
    },
    [remote, targetId, source],
  );

  const basePatch = base.patch;
  const basePatchCheckout = base.patchCheckout;

  const patch = useCallback(
    (p: SetupPatch, opts?: PatchOpts) => {
      basePatch(p);
      return push(opts);
    },
    [basePatch, push],
  );

  const patchCheckout = useCallback(
    (c: Partial<CheckoutSettings>, opts?: PatchOpts) => {
      basePatchCheckout(c);
      return push(opts);
    },
    [basePatchCheckout, push],
  );

  return {
    ...base,
    // Still fetching a server event that isn't cached yet — not "missing".
    missing: base.missing && !loading,
    loading,
    loadError,
    remote,
    patch,
    patchCheckout,
    /** Push local edits made outside `patch` (e.g. seeded default ticket types). */
    sync: push,
  };
}

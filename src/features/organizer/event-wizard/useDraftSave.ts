import { useCallback } from 'react';

import { API_ENABLED } from '@/api/config';
import { publishErrorMessage, saveDraftRemote } from '@/api/ext/organizerEvents';
import { useToast } from '@/components/ui';
import { haptic } from '@/lib/haptics';

import { useBusy } from './useBusy';

/**
 * Wizard "Save & Continue": in API mode the draft is created (POST /events) on the first step and PATCHed on
 * every later one, so it survives leaving the wizard. Resolves `false` (after a toast) when the save failed.
 * Mock mode: resolves `true` straight away — the draft lives in the organizer store only.
 */
export function useDraftSave() {
  const toast = useToast();
  const [saving, run] = useBusy();

  const save = useCallback(
    async (opts?: { setup?: boolean }) => {
      if (!API_ENABLED) return true;
      try {
        await saveDraftRemote(opts);
        return true;
      } catch (e) {
        haptic.error();
        toast(publishErrorMessage(e), 'error');
        return false;
      }
    },
    [toast],
  );

  /** Save, then run `next` only when the save worked. */
  const saveThen = useCallback((next: () => void, opts?: { setup?: boolean }) => run(async () => (await save(opts)) && next()), [run, save]);

  return { saving, save, saveThen };
}

import { useCallback } from 'react';

import { API_ENABLED } from '@/api/config';
import { serverFieldErrors } from '@/api/errors';
import { isRemote, publishErrorMessage, saveDraftRemote } from '@/api/ext/organizerEvents';
import { useToast } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { useEventsStore, useOrganizerStore } from '@/store';

import { useBusy } from './useBusy';

/**
 * Wizard "Save & Continue": in API mode the draft is created (POST /events) on the first step and PATCHed on
 * every later one, so it survives leaving the wizard. Resolves `false` (after a toast) when the save failed.
 * Mock mode: resolves `true` straight away — the draft lives in the organizer store only.
 *
 * R7: editing an event that is already published (live / past / in review): the event fields are held in the local
 * draft and only sent by Review → "Save changes" (`saveDraftRemote`), so backing out of the wizard discards them.
 * Ticket setup (types, groups, rules, fees, questions) still syncs per edit — those calls carry their own
 * server-side checks (e.g. a ticket type with sales can't be deleted) that need immediate feedback.
 */
export function isEditingPublishedEvent() {
  const id = useOrganizerStore.getState().draft.id;
  if (!isRemote(id)) return false;
  const status = useEventsStore.getState().events.find((e) => e.id === id)?.status;
  return !!status && status !== 'draft';
}

type SaveOpts = {
  setup?: boolean;
  /**
   * Server-side validation: a 400 VALIDATION_ERROR is shown under the step's fields. `fieldMap` maps server paths
   * (`title`, `location.address`) to the step's error keys; messages for fields not on this step are toasted.
   */
  onFieldErrors?: (fields: Record<string, string>) => void;
  fieldMap?: Record<string, string>;
  fields?: readonly string[];
};

export function useDraftSave() {
  const toast = useToast();
  const [saving, run] = useBusy();

  const save = useCallback(
    async (opts?: SaveOpts) => {
      if (!API_ENABLED || isEditingPublishedEvent()) return true;
      try {
        await saveDraftRemote(opts?.setup ? { setup: true } : undefined);
        return true;
      } catch (e) {
        haptic.error();
        if (opts?.onFieldErrors) {
          const { fields, other } = serverFieldErrors(e, opts.fieldMap, publishErrorMessage(e), opts.fields);
          opts.onFieldErrors(fields as Record<string, string>);
          if (other) toast(other === 'Validation failed' ? 'Please fix the highlighted fields' : other, 'error');
          else if (Object.keys(fields).length) toast('Please fix the highlighted fields', 'error');
        } else toast(publishErrorMessage(e), 'error');
        return false;
      }
    },
    [toast],
  );

  /** Save, then run `next` only when the save worked. */
  const saveThen = useCallback((next: () => void, opts?: SaveOpts) => run(async () => (await save(opts)) && next()), [run, save]);

  return { saving, save, saveThen };
}

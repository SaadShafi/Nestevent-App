import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useCallback } from 'react';

import type { CheckoutSettings, EventItem, TicketGroup, TicketType } from '@/data/types';
import { useEvent } from '@/hooks/useEvent';
import { lowestTicketPrice } from '@/lib/tickets';
import { emptyCheckout, useEventsStore, useOrganizerStore } from '@/store';

type SetupPatch = { ticketTypes?: TicketType[]; ticketGroups?: TicketGroup[]; checkout?: CheckoutSettings };

/**
 * Ticketing + checkout setup for either the Create Event draft (no `eventId`) or a live event.
 * Writes read the latest store state, so several patches in one handler don't clobber each other.
 */
export function useEventSetup(eventId?: string) {
  const live = !!eventId;
  const event = useEvent(eventId);
  const draftTypes = useOrganizerStore((s) => s.draft.ticketTypes);
  const draftGroups = useOrganizerStore((s) => s.draft.ticketGroups);
  const draftCheckout = useOrganizerStore((s) => s.draft.checkout);

  const ticketTypes = live ? (event?.ticketTypes ?? []) : draftTypes;
  const ticketGroups = (live ? event?.ticketGroups : draftGroups) ?? [];
  const checkout = (live ? event?.checkout : draftCheckout) ?? emptyCheckout();

  const patch = useCallback(
    (p: SetupPatch) => {
      if (eventId) {
        const current = useEventsStore.getState().events.find((e) => e.id === eventId);
        if (!current) return;
        const next: EventItem = { ...current, ...p };
        if (p.ticketTypes) next.priceFrom = lowestTicketPrice(p.ticketTypes, current.priceFrom);
        useEventsStore.getState().upsertEvent(next);
      } else {
        useOrganizerStore.getState().setDraft(p);
      }
    },
    [eventId],
  );

  const patchCheckout = useCallback(
    (c: Partial<CheckoutSettings>) => {
      const current = eventId
        ? useEventsStore.getState().events.find((e) => e.id === eventId)?.checkout
        : useOrganizerStore.getState().draft.checkout;
      patch({ checkout: { ...emptyCheckout(), ...current, ...c } });
    },
    [eventId, patch],
  );

  return { live, event, missing: live && !event, ticketTypes, ticketGroups, checkout, patch, patchCheckout };
}

/** Create Event wizard order after Ticket Types (Figma Organizer flow, "Create Event" row). */
export type WizardStep = 'ticket-types' | 'guest-list' | 'ticket-rules' | 'confirmation' | 'custom-fees' | 'checkout-questions';

const NEXT: Record<WizardStep, string> = {
  'ticket-types': 'guest-list',
  'guest-list': 'ticket-rules',
  'ticket-rules': 'confirmation',
  confirmation: 'custom-fees',
  'custom-fees': 'checkout-questions',
  'checkout-questions': 'review',
};

/**
 * How a setup screen finishes: wizard → push the next step (RSVP events skip the ticketing steps);
 * `?return=1` (from Review) or a live event → go back.
 */
export function useSetupStep(step: WizardStep, eventId?: string) {
  const router = useRouter();
  const params = useLocalSearchParams<{ return?: string }>();
  const attendance = useOrganizerStore((s) => s.draft.attendance);
  const mode: 'wizard' | 'return' | 'live' = eventId ? 'live' : params.return === '1' ? 'return' : 'wizard';

  const finish = () => {
    if (mode !== 'wizard') {
      router.back();
      return;
    }
    // RSVP events have no tickets, so they skip the ticketing steps and go straight to Review.
    const next = step === 'guest-list' && attendance === 'rsvp' ? 'review' : NEXT[step];
    router.push(`/organizer/create-event/${next}` as Href);
  };

  return { mode, wizard: mode === 'wizard', footerLabel: mode === 'wizard' ? 'Save & Continue' : 'Save', finish };
}

/** Route params for the add/edit editors shared by the wizard and live events. */
export const editorParams = (eventId: string | undefined, extra: Record<string, string | undefined> = {}) => {
  const p: Record<string, string> = {};
  Object.entries({ ...extra, eventId }).forEach(([k, v]) => v && (p[k] = v));
  return p;
};

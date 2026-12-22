import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED , CLIENT_VALIDATION } from '@/api/config';
import { draftFeePayer, isRemote, loadHostEvent, publishErrorMessage, publishRemote, saveDraftRemote, setDraftFeePayer, ticketFeePreview } from '@/api/ext/organizerEvents';
import { AppText, Button, ConfirmDialog, Icon, ListRow, Toggle, useToast } from '@/components/ui';
import type { EventStatus, TicketType } from '@/data/types';
import { useMyOrganizations } from '@/features/organizer/hooks';
import { haptic } from '@/lib/haptics';
import { feeSummary, isFeeEnabled, isRuleActive } from '@/lib/ticketing';
import { useEventsStore, useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { EventOverview } from '../../event-ops/components/EventOverview';
import { buildEvent } from '../buildEvent';
import { useBusy } from '../useBusy';

/**
 * Review Event — previews the event like the guest details page. Figma order: Review → Boost → Event Submitted.
 * Publishing a new (or draft) event asks for confirmation, saves it, then offers Boost; editing a published
 * event saves straight to "Event Updated"; Save draft goes to Event Submitted without boosting.
 */
export function ReviewEventScreen() {
  const router = useRouter();
  const toast = useToast();
  const draft = useOrganizerStore((s) => s.draft);
  const setDraft = useOrganizerStore((s) => s.setDraft);
  const resetDraft = useOrganizerStore((s) => s.resetDraft);
  const existing = useEventsStore((s) => s.events.find((e) => e.id === draft.id));
  const upsertEvent = useEventsStore((s) => s.upsertEvent);
  const organizations = useEventsStore((s) => s.organizations);
  const myOrgs = useMyOrganizations();

  const org = useMemo(
    () => organizations.find((o) => o.id === draft.organizationId) ?? myOrgs[0],
    [organizations, draft.organizationId, myOrgs],
  );
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [busy, run] = useBusy();
  const [busyAction, setBusyAction] = useState<EventStatus | null>(null);

  // API mode: GET /events/:id/fee-preview — what buyers pay and what the organizer earns per ticket.
  // W2: who pays the service fee is one choice for the whole event (saved with the draft).
  const [feePreview, setFeePreview] = useState<{ text: string | null; selectable: boolean } | null>(null);
  const [feePayer, setFeePayer] = useState(() => draftFeePayer(draft.id));
  useEffect(() => {
    if (!isRemote(draft.id) || draft.attendance !== 'ticketed') return;
    let alive = true;
    ticketFeePreview(draft.id, feePayer)
      .then((p) => {
        if (!alive) return;
        const invalid = [...p.lines.values()].find((l) => !l.valid);
        setFeePreview({ text: invalid?.error ?? p.summary ?? null, selectable: p.selectable });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [draft.id, draft.attendance, draft.ticketTypes, feePayer]);
  const changeFeePayer = (absorb: boolean) => {
    const payer = absorb ? 'organizer' : 'buyer';
    setDraftFeePayer(draft.id, payer);
    setFeePayer(payer);
  };
  // Editing an event that is already live / past: no boost step, the success screen says "Event Updated".
  const isUpdate = !!existing && existing.status !== 'draft';

  const preview = useMemo(() => buildEvent(draft, org, existing?.status ?? 'draft', existing), [draft, org, existing]);

  const validate = (status: EventStatus) => {
    // API mode: publishing is checked by the server (EVENT_INCOMPLETE lists what is missing).
    if (!CLIENT_VALIDATION) return true;
    if (!draft.name.trim()) {
      haptic.error();
      toast('Give your event a name first', 'error');
      return;
    }
    if (status === 'live' && draft.attendance === 'ticketed' && !draft.ticketTypes.some((t) => t.enabled)) {
      haptic.error();
      toast('Add at least one ticket type before publishing', 'error');
      router.push('/organizer/create-event/ticket-types');
      return false;
    }
    return true;
  };

  const askPublish = () => {
    if (validate('live')) setConfirmPublish(true);
  };

  /** API mode: save the draft (PATCH + setup sync), publish when asked; the server decides live vs in review. */
  const submitRemote = async (status: EventStatus) => {
    setBusyAction(status);
    try {
      const id = useOrganizerStore.getState().draft.id;
      if (status === 'live' && !isUpdate) {
        const res = await publishRemote(id, 'draft');
        haptic.success();
        toast(res.inReview ? 'Submitted — your event is in review' : 'Event published', 'success');
        router.push('/organizer/create-event/boost');
        return;
      }
      const saved = await saveDraftRemote();
      if (saved) await loadHostEvent(saved.id).catch(() => undefined);
      haptic.success();
      resetDraft();
      toast(status === 'draft' ? 'Draft saved' : 'Event updated', 'success');
      router.replace({ pathname: '/organizer/create-event/submitted', params: isUpdate && status === 'live' ? { mode: 'updated' } : {} });
    } catch (e) {
      haptic.error();
      toast(publishErrorMessage(e), 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const submit = (status: EventStatus) => {
    if (!validate(status)) return;
    if (API_ENABLED) {
      void run(() => submitRemote(status));
      return;
    }
    const finalStatus: EventStatus = status === 'live' && existing?.status === 'past' ? 'past' : status;
    upsertEvent(buildEvent(draft, org, finalStatus, existing));
    haptic.success();
    if (status === 'live' && !isUpdate) {
      // Keep the draft: the Boost step attaches the boost to this event, then resets it.
      toast('Event published', 'success');
      router.push('/organizer/create-event/boost');
      return;
    }
    resetDraft();
    toast(status === 'draft' ? 'Draft saved' : 'Event updated', 'success');
    router.replace({ pathname: '/organizer/create-event/submitted', params: isUpdate && status === 'live' ? { mode: 'updated' } : {} });
  };

  const editTicket = (tt: TicketType) => router.push({ pathname: '/organizer/create-event/ticket-type', params: { id: tt.id } });
  const edit = (step: 'custom-fees' | 'checkout-questions' | 'confirmation' | 'ticket-rules') =>
    router.push({ pathname: `/organizer/create-event/${step}`, params: { return: '1' } });
  const rules = draft.ticketTypes.filter((t) => isRuleActive(t.options?.link));

  const checkout = draft.checkout;
  const fees = checkout?.customFees ?? [];
  const questions = checkout?.questions ?? [];
  const confirmation = checkout?.confirmationMessage?.trim();
  const terms = checkout?.termsOfService?.trim();

  return (
    <EventOverview
      event={preview}
      org={org}
      headerTitle="Review Event"
      onToggleAttendees={(v) => setDraft({ showAttendeesPublic: v })}
      onEditTicket={editTicket}
      footer={
        <View style={styles.footer}>
          <Button title="Save draft" variant="white" style={styles.flex} loading={busy && busyAction === 'draft'} disabled={busy} onPress={() => submit('draft')} />
          <Button
            title={isUpdate ? 'Save changes' : 'Publish event'}
            style={styles.flex}
            loading={busy && busyAction === 'live'}
            disabled={busy}
            onPress={isUpdate ? () => submit('live') : askPublish}
          />
        </View>
      }>
      {draft.attendance === 'ticketed' ? (
        <>
          <AppText variant="h3" style={styles.sectionTitle}>
            Checkout
          </AppText>
          {feePreview ? (
            <ListRow
              title={feePreview.selectable ? 'Absorb service fees' : 'Fees & payouts'}
              subtitle={feePreview.text ?? undefined}
              icon="calculator-outline"
              right={feePreview.selectable ? <Toggle value={feePayer === 'organizer'} onValueChange={changeFeePayer} /> : undefined}
            />
          ) : null}
          <ListRow
            title="Ticket rules"
            subtitle={rules.length ? `${rules.length} active rule${rules.length === 1 ? '' : 's'}` : 'None'}
            icon="git-branch-outline"
            chevron
            onPress={() => edit('ticket-rules')}
          />
          <ListRow
            title="Custom fees"
            subtitle={fees.filter(isFeeEnabled).length ? fees.filter(isFeeEnabled).map((f) => `${f.name} ${feeSummary(f)}`).join(', ') : 'None'}
            icon="cash-outline"
            chevron
            onPress={() => edit('custom-fees')}
          />
          <ListRow
            title="Checkout questions"
            subtitle={questions.length ? `${questions.length} question${questions.length === 1 ? '' : 's'} · ${questions.filter((q) => q.required).length} required` : 'None'}
            icon="help-circle-outline"
            chevron
            onPress={() => edit('checkout-questions')}
          />
          <ListRow title="Confirmation message" subtitle={confirmation || 'Default message'} icon="chatbox-ellipses-outline" chevron onPress={() => edit('confirmation')} />
          <ListRow
            title="Terms of service"
            subtitle={terms ? 'Guests must accept before paying' : 'Not added'}
            icon="document-text-outline"
            chevron
            onPress={() => router.push({ pathname: '/organizer/create-event', params: { return: '1' } })}
          />
        </>
      ) : null}
      <ConfirmDialog
        visible={confirmPublish}
        onClose={() => setConfirmPublish(false)}
        title="Publish event?"
        message={`"${draft.name.trim() || 'Your event'}" will go live and guests can find it${draft.attendance === 'ticketed' ? ' and buy tickets' : ''}.`}
        icon={<Icon name="rocket-outline" size={34} color={colors.primary} />}
        confirmLabel="Publish"
        onConfirm={() => submit('live')}
      />
    </EventOverview>
  );
}

export default ReviewEventScreen;

const styles = StyleSheet.create({
  footer: { flexDirection: 'row', gap: 12 },
  flex: { flex: 1 },
  sectionTitle: { marginTop: 12, marginBottom: 10 },
});

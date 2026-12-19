import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, Button, ConfirmDialog, Icon, ListRow, useToast } from '@/components/ui';
import type { EventStatus, TicketType } from '@/data/types';
import { useMyOrganizations } from '@/features/organizer/hooks';
import { haptic } from '@/lib/haptics';
import { feeSummary, isFeeEnabled, isRuleActive } from '@/lib/ticketing';
import { useEventsStore, useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { EventOverview } from '../../event-ops/components/EventOverview';
import { buildEvent } from '../buildEvent';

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
  // Editing an event that is already live / past: no boost step, the success screen says "Event Updated".
  const isUpdate = !!existing && existing.status !== 'draft';

  const preview = useMemo(() => buildEvent(draft, org, existing?.status ?? 'draft', existing), [draft, org, existing]);

  const validate = (status: EventStatus) => {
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

  const submit = (status: EventStatus) => {
    if (!validate(status)) return;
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
          <Button title="Save draft" variant="white" style={styles.flex} onPress={() => submit('draft')} />
          <Button title={isUpdate ? 'Save changes' : 'Publish event'} style={styles.flex} onPress={isUpdate ? () => submit('live') : askPublish} />
        </View>
      }>
      {draft.attendance === 'ticketed' ? (
        <>
          <AppText variant="h3" style={styles.sectionTitle}>
            Checkout
          </AppText>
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

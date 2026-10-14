import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import { Button, ConfirmDialog, EmptyState, Header, Icon, Screen, useToast } from '@/components/ui';
import type { TicketType } from '@/data/types';
import { useEvent } from '@/hooks/useEvent';
import { haptic } from '@/lib/haptics';
import { useEventsStore, useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { AddTicketTypeSheet } from '../../shared/AddTicketTypeSheet';
import { TicketTypeCard } from '../../shared/TicketTypeCard';
import { defaultTicketTypes, duplicateTicketType, moveItem, type TicketPresetKey } from '../../shared/utils';
import { WizardHeading } from '../../shared/WizardHeading';

const priceFromOf = (types: TicketType[]) => {
  // "From" price = cheapest ticket a guest can actually see and buy online.
  const priced = types.filter((t) => t.enabled && !t.isGuestList && !t.options?.hidden && !t.options?.disabled && t.options?.availableOnline !== false);
  const pool = priced.length ? priced : types;
  return pool.length ? Math.min(...pool.map((t) => t.price)) : 0;
};

/**
 * Ticket Types — configuration hub. Wizard step by default; with `eventId` it manages a live
 * event's ticket types (Organizer View Event → Ticket types).
 */
export function TicketTypesScreen({ eventId }: { eventId?: string } = {}) {
  const router = useRouter();
  const toast = useToast();
  const draftTypes = useOrganizerStore((s) => s.draft.ticketTypes);
  const attendance = useOrganizerStore((s) => s.draft.attendance);
  const setDraft = useOrganizerStore((s) => s.setDraft);
  const event = useEvent(eventId);
  const upsertEvent = useEventsStore((s) => s.upsertEvent);
  const [pendingRemove, setPendingRemove] = useState<TicketType | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const isFocused = useIsFocused();

  const ticketTypes = eventId ? (event?.ticketTypes ?? []) : draftTypes;
  const setTypes = (next: TicketType[]) => {
    if (eventId) {
      if (event) upsertEvent({ ...event, ticketTypes: next, priceFrom: priceFromOf(next) });
    } else setDraft({ ticketTypes: next });
  };

  // Seed the hub only while this step is on screen. Review calls resetDraft() while this screen is
  // still mounted underneath, and seeding then would hand the *next* draft three ticket types.
  useEffect(() => {
    if (!eventId && isFocused && draftTypes.length === 0) setDraft({ ticketTypes: defaultTicketTypes() });
  }, [eventId, isFocused, draftTypes.length, setDraft]);

  const update = (tt: TicketType) => setTypes(ticketTypes.map((t) => (t.id === tt.id ? tt : t)));

  const openForm = (params: { id?: string; preset?: TicketPresetKey }) =>
    router.push({ pathname: '/organizer/create-event/ticket-type', params: eventId ? { ...params, eventId } : params });

  const duplicate = (tt: TicketType, index: number) => {
    haptic.light();
    const copy = duplicateTicketType(tt);
    const next = [...ticketTypes];
    next.splice(index + 1, 0, copy);
    setTypes(next);
    toast(`Duplicated ${tt.name}`, 'success');
  };

  const askRemove = (tt: TicketType) => {
    if (tt.sold > 0) {
      haptic.error();
      toast(`${tt.name} has sales — disable it instead of deleting`, 'error');
      return;
    }
    setPendingRemove(tt);
  };

  const next = () => {
    if (eventId) {
      router.back();
      return;
    }
    if (!ticketTypes.some((t) => t.enabled && !t.options?.disabled)) {
      haptic.error();
      toast('Enable at least one ticket type', 'error');
      return;
    }
    router.push(attendance === 'ticketed' ? '/organizer/create-event/checkout' : '/organizer/create-event/guest-list');
  };

  if (eventId && !event) {
    return (
      <Screen>
        <Header title="Ticket types" />
        <EmptyState icon="alert-circle-outline" title="Event not found" message="This event may have been deleted." />
      </Screen>
    );
  }

  return (
    <Screen scroll footer={<Button title={eventId ? 'Done' : 'Save & Continue'} variant="white" onPress={next} />}>
      {eventId ? <Header title="Ticket types" /> : <Header left="back" />}
      {eventId ? null : <WizardHeading title="Ticket Types" subtitle="Ticket configuration hub" />}

      <Button
        title="Add ticket type"
        variant="outlinePrimary"
        left={<Icon name="add" size={18} color={colors.primary} />}
        onPress={() => setAddOpen(true)}
        style={styles.add}
      />

      {ticketTypes.length === 0 ? (
        <EmptyState icon="ticket-outline" title="No ticket types yet" message="Add a ticket type so guests can buy tickets." />
      ) : null}

      {ticketTypes.map((tt, i) => (
        <TicketTypeCard
          key={tt.id}
          ticket={tt}
          onEdit={() => openForm({ id: tt.id })}
          onRemove={() => askRemove(tt)}
          onDuplicate={() => duplicate(tt, i)}
          onMoveUp={i > 0 ? () => setTypes(moveItem(ticketTypes, i, -1)) : undefined}
          onMoveDown={i < ticketTypes.length - 1 ? () => setTypes(moveItem(ticketTypes, i, 1)) : undefined}
          onToggle={tt.isGuestList ? (v) => update({ ...tt, enabled: v }) : undefined}
        />
      ))}

      <AddTicketTypeSheet visible={addOpen} onClose={() => setAddOpen(false)} onPick={(preset) => openForm({ preset })} />

      <ConfirmDialog
        visible={!!pendingRemove}
        onClose={() => setPendingRemove(null)}
        title="Remove ticket type?"
        message={pendingRemove ? `"${pendingRemove.name}" will be removed from this event.` : undefined}
        confirmLabel="Remove"
        confirmVariant="danger"
        onConfirm={() => {
          if (!pendingRemove) return;
          haptic.medium();
          // Drop links pointing at the removed ticket so nothing stays gated on a ticket that no longer exists.
          setTypes(
            ticketTypes
              .filter((t) => t.id !== pendingRemove.id)
              .map((t) => (t.options?.link?.ticketTypeId === pendingRemove.id ? { ...t, options: { ...t.options, link: undefined } } : t)),
          );
        }}
      />
    </Screen>
  );
}

export default TicketTypesScreen;

const styles = StyleSheet.create({
  add: { marginTop: 4, marginBottom: 16 },
});

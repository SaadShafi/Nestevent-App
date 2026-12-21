import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { InfoNote } from '@/components/ticketing';
import { AppText, Button, ConfirmDialog, DateTimeField, Header, IconButton, Input, Screen, Select, useToast } from '@/components/ui';
import type { TicketValidity } from '@/data/types';
import { useEvent } from '@/hooks/useEvent';
import { haptic } from '@/lib/haptics';
import { ticketValidity } from '@/lib/ticketing';
import { useEventsStore } from '@/store';
import { colors, radius } from '@/theme';

import { MissingEvent } from '../../checkout-setup/screens/CustomFeesScreen';
import { DateTimePair } from '../../event-wizard/components/FormBits';
import { useBusy } from '../../event-wizard/useBusy';
import { useValiditySync } from '../useValiditySync';

const MODES: { mode: TicketValidity['mode']; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }[] = [
  { mode: 'datetime', label: 'Date & Time', icon: 'ticket-outline' },
  { mode: 'date', label: 'Date Only', icon: 'storefront' },
  { mode: 'duration', label: 'Duration (After Purchase)', icon: 'ticket-outline' },
];

/** Figma "Add Validity Rule". `?ticket` edits that ticket type's rule. */
export function ValidityRuleScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id, ticket } = useLocalSearchParams<{ id: string; ticket?: string }>();
  const event = useEvent(id);
  const upsertEvent = useEventsStore((s) => s.upsertEvent);
  const { push } = useValiditySync(id);
  const [saving, run] = useBusy();
  const existing = event?.ticketTypes.find((t) => t.id === ticket);
  const current = ticketValidity(existing);

  const [ticketId, setTicketId] = useState<string | null>(existing?.id ?? null);
  const [mode, setMode] = useState<TicketValidity['mode']>(current?.mode ?? 'datetime');
  const [from, setFrom] = useState<Date | null>(current?.from ? new Date(current.from) : event ? new Date(new Date(event.startDate).getTime() - 90 * 60_000) : null);
  const [until, setUntil] = useState<Date | null>(current?.until ? new Date(current.until) : event ? new Date(event.endDate) : null);
  const [hours, setHours] = useState(current?.durationHours ? String(current.durationHours) : '24');
  const [error, setError] = useState<string | undefined>();
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!event) return <MissingEvent title="Add Validity Rule" />;

  // A ticket type has one rule; new rules only offer ticket types without one.
  const options = event.ticketTypes.filter((t) => t.id === existing?.id || !ticketValidity(t)).map((t) => ({ value: t.id, label: t.name }));

  const writeRule = (ttId: string, validity: TicketValidity | undefined) =>
    upsertEvent({
      ...event,
      // Adding the first rule switches the feature on.
      validityEnabled: validity ? true : event.validityEnabled,
      ticketTypes: event.ticketTypes.map((t) => (t.id === ttId ? { ...t, options: { ...t.options, validity, validUntil: undefined } } : t)),
    });

  const save = async () => {
    let e: string | undefined;
    const h = parseInt(hours, 10);
    if (!ticketId) e = 'Choose a ticket type';
    else if (mode === 'duration' && !(h > 0)) e = 'Enter how many hours the ticket stays valid';
    else if (mode !== 'duration' && !from && !until) e = 'Pick a start and/or end';
    else if (mode !== 'duration' && from && until && from.getTime() >= until.getTime()) e = 'The ticket must become valid before it expires';
    setError(e);
    if (e || !ticketId) {
      haptic.error();
      return;
    }
    const validity: TicketValidity =
      mode === 'duration' ? { mode, durationHours: h } : { mode, from: from?.toISOString(), until: until?.toISOString() };
    writeRule(ticketId, validity);
    if (!(await push())) return;
    haptic.success();
    toast('Validity rule saved', 'success');
    router.back();
  };

  return (
    <Screen scroll keyboard footer={<Button title="Save Rule" variant="white" loading={saving} onPress={() => run(save)} />}>
      <Header
        title={existing ? 'Edit Validity Rule' : 'Add Validity Rule'}
        right={
          existing ? (
            <IconButton name="trash-outline" color={colors.danger} backgroundColor={colors.dangerSoft} onPress={() => setConfirmDelete(true)} accessibilityLabel="Delete rule" />
          ) : undefined
        }
      />

      <Select label="Ticket Type" options={options} value={ticketId} onChange={(v) => (setTicketId(v), setError(undefined))} placeholder="Select ticket type" sheetTitle="Ticket Type" />

      <AppText variant="label" style={styles.label}>
        Validity Type
      </AppText>
      <View style={styles.modes}>
        {MODES.map((m) => {
          const on = mode === m.mode;
          return (
            <Pressable
              key={m.mode}
              onPress={() => {
                haptic.selection();
                setMode(m.mode);
                setError(undefined);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={[styles.mode, on && styles.modeOn]}>
              <MaterialCommunityIcons name={m.icon} size={22} color={on ? colors.primary : colors.text} />
              <AppText variant="captionMedium" center color={on ? colors.primary : colors.text}>
                {m.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      {mode === 'duration' ? (
        <Input
          label="Valid for (hours after purchase)"
          placeholder="24"
          value={hours}
          onChangeText={(t) => (setHours(t.replace(/[^0-9]/g, '')), setError(undefined))}
          keyboardType="number-pad"
        />
      ) : mode === 'date' ? (
        <>
          <DateTimeField label="Start (Valid From)" mode="date" value={from} onChange={(d) => (setFrom(d), setError(undefined))} />
          <DateTimeField label="End (Expires At)" mode="date" value={until} onChange={(d) => (setUntil(d), setError(undefined))} />
        </>
      ) : (
        <>
          <DateTimePair label="Start (Valid From)" value={from} onChange={(d) => (setFrom(d), setError(undefined))} />
          <DateTimePair label="End (Expires At)" value={until} onChange={(d) => (setUntil(d), setError(undefined))} />
        </>
      )}

      {error ? (
        <AppText variant="caption" color={colors.danger} style={styles.error}>
          {error}
        </AppText>
      ) : null}

      <InfoNote>
        {mode === 'duration'
          ? 'The ticket will only be valid for the selected number of hours after purchase.'
          : mode === 'date'
            ? 'The ticket will only be valid on the selected dates.'
            : 'The ticket will only be valid within the selected date and time range.'}
      </InfoNote>

      <ConfirmDialog
        visible={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete validity rule?"
        message={existing ? `${existing.name} tickets will stay valid for the whole event.` : undefined}
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={async () => {
          if (!existing) return;
          haptic.medium();
          writeRule(existing.id, undefined);
          await push();
          router.back();
        }}
      />
    </Screen>
  );
}

export default ValidityRuleScreen;

const styles = StyleSheet.create({
  label: { marginBottom: 10 },
  modes: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  mode: {
    flex: 1,
    minHeight: 90,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 6,
  },
  modeOn: { borderColor: colors.primary },
  error: { marginTop: -4, marginBottom: 12, marginLeft: 6 },
});

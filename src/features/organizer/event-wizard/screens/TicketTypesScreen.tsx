import { useIsFocused, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { CHECK_GREEN, CheckCircle, SectionTicketRow, TicketSectionCard } from '@/components/ticketing';
import { AppText, Button, ConfirmDialog, EmptyState, Header, Icon, IconButton, Screen, Toggle, useToast, type IoniconName } from '@/components/ui';
import type { TicketGroup, TicketType } from '@/data/types';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { pruneGroups, sectionMeta, ticketSections } from '@/lib/ticketing';
import { useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { MissingEvent } from '../../checkout-setup/screens/CustomFeesScreen';
import { AddTicketTypeSheet } from '../../shared/AddTicketTypeSheet';
import { editorParams, useEventSetup, useSetupStep } from '../../shared/useEventSetup';
import { defaultTicketTypes, duplicateTicketType, moveItem, ticketStatusChips, ticketSummary, type TicketPresetKey } from '../../shared/utils';
import { WizardHeading } from '../../shared/WizardHeading';

const price = (t: TicketType) => (t.price > 0 ? formatCurrency(t.price, { decimals: 2 }) : 'Free');

/** Small round pencil / trash next to a section title (Figma Ticket Types hub). */
function MiniAction({ icon, onPress, danger, label }: { icon: IoniconName; onPress: () => void; danger?: boolean; label: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} accessibilityLabel={label} style={styles.mini}>
      <Icon name={icon} size={12} color={danger ? colors.danger : colors.text} />
    </Pressable>
  );
}

/**
 * Ticket Types — configuration hub (Figma: groups as collapsible cards + Add Ticket Type / + Create Group).
 * Wizard step by default; with `eventId` it manages a live event's ticket types.
 */
export function TicketTypesScreen({ eventId }: { eventId?: string } = {}) {
  const router = useRouter();
  const toast = useToast();
  const { ticketTypes, ticketGroups, patch, missing } = useEventSetup(eventId);
  const { finish } = useSetupStep('ticket-types', eventId);
  const draftCount = useOrganizerStore((s) => s.draft.ticketTypes.length);
  const [pendingRemove, setPendingRemove] = useState<TicketType | null>(null);
  const [pendingGroup, setPendingGroup] = useState<TicketGroup | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const isFocused = useIsFocused();

  // Seed the hub only while this step is on screen. Review calls resetDraft() while this screen is
  // still mounted underneath, and seeding then would hand the *next* draft three ticket types.
  useEffect(() => {
    if (!eventId && isFocused && draftCount === 0) useOrganizerStore.getState().setDraft({ ticketTypes: defaultTicketTypes() });
  }, [eventId, isFocused, draftCount]);

  if (missing) return <MissingEvent title="Ticket types" />;

  const setTypes = (next: TicketType[]) => patch({ ticketTypes: next, ticketGroups: pruneGroups(ticketGroups, next) });
  const update = (tt: TicketType) => setTypes(ticketTypes.map((t) => (t.id === tt.id ? tt : t)));
  const setGroup = (g: TicketGroup) => patch({ ticketGroups: ticketGroups.map((x) => (x.id === g.id ? g : x)) });

  const openTicket = (params: { id?: string; preset?: TicketPresetKey }) =>
    router.push({ pathname: '/organizer/create-event/ticket-type', params: editorParams(eventId, params) });
  const openGroup = (path: 'ticket-group' | 'manage-group', id?: string) =>
    router.push({ pathname: `/organizer/create-event/${path}`, params: editorParams(eventId, { id }) });

  const askRemove = (tt: TicketType) => {
    if (tt.sold > 0) {
      haptic.error();
      toast(`${tt.name} has sales — disable it instead of deleting`, 'error');
      return;
    }
    setPendingRemove(tt);
  };

  const next = () => {
    if (!eventId && !ticketTypes.some((t) => t.enabled && !t.options?.disabled)) {
      haptic.error();
      toast('Enable at least one ticket type', 'error');
      return;
    }
    finish();
  };

  const sections = ticketSections(ticketTypes, ticketGroups);

  return (
    <Screen scroll footer={<Button title={eventId ? 'Done' : 'Save & Continue'} variant="white" onPress={next} />}>
      {eventId ? <Header title="Ticket Types" /> : <Header left="back" />}
      <WizardHeading title="Ticket Types" subtitle="Ticket configuration hub" />

      <View style={styles.actions}>
        <Button title="Add Ticket Type" variant="white" style={styles.flex} onPress={() => setAddOpen(true)} />
        <Button title="+ Create Group" style={styles.flex} onPress={() => openGroup('ticket-group')} />
      </View>

      {ticketTypes.length === 0 && ticketGroups.length === 0 ? (
        <EmptyState icon="ticket-outline" title="No ticket types yet" message="Add a ticket type so guests can buy tickets." />
      ) : null}

      {sections.map((s) => {
        if (s.group) {
          const g = s.group;
          return (
            <TicketSectionCard
              key={s.key}
              icon="crown"
              title={g.name}
              meta={`${sectionMeta(s.tickets)}${g.visible ? '' : ' · Hidden'}`}
              defaultOpen={s === sections[0]}
              titleRight={
                <View style={styles.miniRow}>
                  <MiniAction icon="pencil" label={`Manage ${g.name}`} onPress={() => openGroup('manage-group', g.id)} />
                  <MiniAction icon="trash" danger label={`Delete ${g.name}`} onPress={() => setPendingGroup(g)} />
                </View>
              }>
              {s.tickets.length === 0 ? (
                <Pressable onPress={() => openGroup('manage-group', g.id)} style={styles.emptyGroup}>
                  <AppText variant="caption" secondary>
                    No tickets in this group yet — tap to add some.
                  </AppText>
                </Pressable>
              ) : null}
              {s.tickets.map((t) => (
                <SectionTicketRow
                  key={t.id}
                  name={t.name}
                  price={price(t)}
                  dim={!t.enabled}
                  onPress={() => openTicket({ id: t.id })}
                  left={
                    <Pressable
                      onPress={() => {
                        haptic.selection();
                        update({ ...t, enabled: !t.enabled });
                      }}
                      hitSlop={8}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: t.enabled }}
                      accessibilityLabel={`${t.name} on sale`}>
                      <CheckCircle checked={t.enabled} color={CHECK_GREEN} />
                    </Pressable>
                  }
                />
              ))}
              <View style={styles.visibility}>
                <AppText variant="h3" style={styles.flex}>
                  Visibility
                </AppText>
                <Toggle
                  value={g.visible}
                  onValueChange={(v) => {
                    haptic.selection();
                    setGroup({ ...g, visible: v });
                  }}
                />
              </View>
            </TicketSectionCard>
          );
        }

        const t = s.tickets[0]!;
        const i = ticketTypes.indexOf(t);
        const chips = ticketStatusChips(t);
        return (
          <TicketSectionCard
            key={s.key}
            icon="ticket"
            title={t.name}
            meta={`${ticketSummary(t)}`}
            titleRight={
              <View style={styles.miniRow}>
                <MiniAction icon="pencil" label={`Edit ${t.name}`} onPress={() => openTicket({ id: t.id })} />
                <MiniAction icon="trash" danger label={`Remove ${t.name}`} onPress={() => askRemove(t)} />
              </View>
            }>
            <AppText variant="caption" secondary>
              {t.sold.toLocaleString('en-US')} / {t.quantity.toLocaleString('en-US')} sold
            </AppText>
            {chips.length ? (
              <View style={styles.chips}>
                {chips.map((c) => (
                  <View key={c.label} style={styles.chip}>
                    <AppText variant="captionMedium" secondary>
                      {c.label}
                    </AppText>
                  </View>
                ))}
              </View>
            ) : null}
            <View style={styles.toolbar}>
              <IconButton name="arrow-up" size={32} iconSize={15} backgroundColor={colors.surfaceHigh} color={i > 0 ? colors.text : colors.textMuted} onPress={i > 0 ? () => setTypes(moveItem(ticketTypes, i, -1)) : undefined} accessibilityLabel="Move up" />
              <IconButton
                name="arrow-down"
                size={32}
                iconSize={15}
                backgroundColor={colors.surfaceHigh}
                color={i < ticketTypes.length - 1 ? colors.text : colors.textMuted}
                onPress={i < ticketTypes.length - 1 ? () => setTypes(moveItem(ticketTypes, i, 1)) : undefined}
                accessibilityLabel="Move down"
              />
              <IconButton
                name="copy-outline"
                size={32}
                iconSize={15}
                backgroundColor={colors.surfaceHigh}
                onPress={() => {
                  haptic.light();
                  const copy = duplicateTicketType(t);
                  const nextTypes = [...ticketTypes];
                  nextTypes.splice(i + 1, 0, copy);
                  setTypes(nextTypes);
                  toast(`Duplicated ${t.name}`, 'success');
                }}
                accessibilityLabel="Duplicate ticket type"
              />
              <View style={styles.flex} />
              <AppText variant="label">On sale</AppText>
              <Toggle
                value={t.enabled}
                onValueChange={(v) => {
                  haptic.selection();
                  update({ ...t, enabled: v });
                }}
              />
            </View>
          </TicketSectionCard>
        );
      })}

      <AddTicketTypeSheet visible={addOpen} onClose={() => setAddOpen(false)} onPick={(preset) => openTicket({ preset })} />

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

      <ConfirmDialog
        visible={!!pendingGroup}
        onClose={() => setPendingGroup(null)}
        title="Delete group?"
        message={pendingGroup ? `"${pendingGroup.name}" will be removed. Its tickets stay on sale as individual ticket types.` : undefined}
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={() => {
          if (!pendingGroup) return;
          haptic.medium();
          patch({ ticketGroups: ticketGroups.filter((g) => g.id !== pendingGroup.id) });
        }}
      />
    </Screen>
  );
}

export default TicketTypesScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  actions: { flexDirection: 'row', gap: 12, marginBottom: 18 },
  miniRow: { flexDirection: 'row', gap: 6 },
  mini: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  visibility: { flexDirection: 'row', alignItems: 'center', paddingTop: 16, paddingBottom: 4 },
  emptyGroup: { paddingVertical: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  chip: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: colors.surfaceHigh },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
});

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { CHECK_GREEN, CheckCircle, IconBox, SectionTicketRow } from '@/components/ticketing';
import { AppText, BottomSheet, Button, EmptyState, Header, Icon, IconButton, ListRow, Screen, useToast } from '@/components/ui';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

import { editorParams } from '../../shared/useEventSetup';
import { useEventSetup } from '../../event-wizard/useRemoteSetup';
import { WizardHeading } from '../../shared/WizardHeading';
import { useBusy } from '../../event-wizard/useBusy';

/**
 * Figma "Manage Group" — which tickets belong to the group (check = on sale, trash = take out of the group),
 * "+ Add Ticket" to pull in an existing ticket type or create a new one in the group.
 */
export function ManageGroupScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id, eventId } = useLocalSearchParams<{ id: string; eventId?: string }>();
  const { ticketTypes, ticketGroups, patch } = useEventSetup(eventId);
  const group = ticketGroups.find((g) => g.id === id);

  const [memberIds, setMemberIds] = useState<string[]>(group?.ticketTypeIds ?? []);
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() => Object.fromEntries(ticketTypes.map((t) => [t.id, t.enabled])));
  const [sheet, setSheet] = useState(false);

  // A ticket created from "+ Add Ticket" lands in the group from the ticket form; pick it up on return.
  const storeIds = group?.ticketTypeIds.join('|');
  useEffect(() => {
    if (!group) return;
    setMemberIds((cur) => [...cur, ...group.ticketTypeIds.filter((x) => !cur.includes(x))]);
    setEnabled((cur) => ({ ...Object.fromEntries(ticketTypes.map((t) => [t.id, t.enabled])), ...cur }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeIds]);

  if (!group) {
    return (
      <Screen>
        <Header left="back" />
        <EmptyState icon="albums-outline" title="Group not found" message="This group may have been deleted." />
      </Screen>
    );
  }

  const members = memberIds.map((mid) => ticketTypes.find((t) => t.id === mid)).filter((t) => !!t);
  const otherGroupOf = (ttId: string) => ticketGroups.find((g) => g.id !== group.id && g.ticketTypeIds.includes(ttId));
  const candidates = ticketTypes.filter((t) => !memberIds.includes(t.id));

  const [saving, run] = useBusy();
  const save = async () => {
    // A ticket lives in one group: adding it here removes it from any other group.
    const nextGroups = ticketGroups.map((g) =>
      g.id === group.id ? { ...g, ticketTypeIds: memberIds } : { ...g, ticketTypeIds: g.ticketTypeIds.filter((x) => !memberIds.includes(x)) },
    );
    if (!(await patch({ ticketGroups: nextGroups, ticketTypes: ticketTypes.map((t) => (memberIds.includes(t.id) ? { ...t, enabled: enabled[t.id] ?? t.enabled } : t)) }))) return;
    haptic.success();
    toast('Group updated', 'success');
    router.back();
  };

  return (
    <Screen scroll footer={<Button title="Update Group" loading={saving} onPress={() => run(save)} />}>
      <Header left="back" />
      <WizardHeading title="Manage Group" />

      <View style={styles.summary}>
        <IconBox kind="crown" />
        <View style={styles.flex}>
          <AppText variant="h2" numberOfLines={1}>
            {group.name}
          </AppText>
          <AppText variant="caption" secondary style={styles.meta}>
            {members.length} Ticket{members.length === 1 ? '' : 's'}
            {group.visible ? '' : ' · Hidden'}
          </AppText>
        </View>
        <IconButton
          name="pencil"
          size={32}
          iconSize={14}
          backgroundColor={colors.surfaceHigh}
          onPress={() => router.push({ pathname: '/organizer/create-event/ticket-group', params: editorParams(eventId, { id: group.id }) })}
          accessibilityLabel="Edit group details"
        />
      </View>

      <AppText variant="h2" style={styles.heading}>
        Group Tickets
      </AppText>
      <AppText variant="caption" secondary style={styles.sub}>
        Add or remove tickets from this group
      </AppText>

      {members.length ? (
        <View style={styles.list}>
          {members.map((t, i) => {
            const on = enabled[t.id] ?? t.enabled;
            return (
              <SectionTicketRow
                key={t.id}
                name={t.name}
                price={t.price > 0 ? formatCurrency(t.price, { decimals: 2 }) : 'Free'}
                last={i === members.length - 1}
                dim={!on}
                left={
                  <Pressable
                    onPress={() => {
                      haptic.selection();
                      setEnabled({ ...enabled, [t.id]: !on });
                    }}
                    hitSlop={8}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={`${t.name} on sale`}>
                    <CheckCircle checked={on} color={CHECK_GREEN} />
                  </Pressable>
                }
                right={
                  <Pressable
                    onPress={() => {
                      haptic.light();
                      setMemberIds(memberIds.filter((x) => x !== t.id));
                    }}
                    hitSlop={8}
                    accessibilityLabel={`Remove ${t.name} from group`}>
                    <Icon name="trash-outline" size={18} color={colors.danger} />
                  </Pressable>
                }
              />
            );
          })}
        </View>
      ) : (
        <AppText variant="caption" muted style={styles.empty}>
          No tickets in this group yet.
        </AppText>
      )}

      <Button title="+ Add Ticket" variant="white" onPress={() => setSheet(true)} style={styles.add} />

      <BottomSheet visible={sheet} onClose={() => setSheet(false)} title="Add Ticket" scroll>
        <ListRow
          title="Create new ticket type"
          subtitle={`Added straight into ${group.name}`}
          icon="add-circle-outline"
          chevron
          onPress={() => {
            setSheet(false);
            setTimeout(() => router.push({ pathname: '/organizer/create-event/ticket-type', params: editorParams(eventId, { groupId: group.id }) }), 250);
          }}
        />
        {candidates.map((t) => {
          const other = otherGroupOf(t.id);
          return (
            <ListRow
              key={t.id}
              title={t.name}
              subtitle={`${t.price > 0 ? formatCurrency(t.price, { decimals: 2 }) : 'Free'}${other ? ` · moves from ${other.name}` : ''}`}
              icon="ticket-outline"
              onPress={() => {
                haptic.selection();
                setMemberIds([...memberIds, t.id]);
                setSheet(false);
              }}
            />
          );
        })}
        {candidates.length === 0 ? (
          <AppText variant="caption" secondary style={styles.empty}>
            Every ticket type is already in this group.
          </AppText>
        ) : null}
      </BottomSheet>
    </Screen>
  );
}

export default ManageGroupScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: colors.surface, borderRadius: radius.xl, padding: 10, paddingRight: 14 },
  meta: { marginTop: 4 },
  heading: { marginTop: 28 },
  sub: { marginTop: 8, marginBottom: 12, fontSize: 14 },
  list: { backgroundColor: colors.surface, borderRadius: radius.xl, paddingHorizontal: 10, paddingRight: 16 },
  empty: { marginVertical: 12 },
  add: { marginTop: 28 },
});

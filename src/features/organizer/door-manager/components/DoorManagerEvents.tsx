import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { EventCard } from '@/components/EventCard';
import { syncDoorAccess } from '@/api/ext/organizerBusiness';
import { AppText, EmptyState, Icon } from '@/components/ui';
import { isEventPast } from '@/lib/eventStatus';
import { haptic } from '@/lib/haptics';
import { doorEventIds, useEventsStore, useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { useRemoteSync } from '../../marketing/useRemoteList';

/**
 * Door Manager mode (accepted Team Invitation): the events this user scans tickets for. No earnings,
 * stats or create actions. Tapping an event opens "View Event - Door Manager".
 */
export function DoorManagerEvents() {
  const router = useRouter();
  const invites = useOrganizerStore((s) => s.teamInvites);
  const setDoorMode = useOrganizerStore((s) => s.setDoorMode);
  const doorOnly = useOrganizerStore((s) => s.doorOnly);
  const events = useEventsStore((s) => s.events);
  const organizations = useEventsStore((s) => s.organizations);
  // API mode: organizations where I'm a Door Manager (+ their events) → accepted "invites".
  const remote = useRemoteSync(syncDoorAccess, [], 'Could not load your door assignments');

  const { rows, orgNames } = useMemo(() => {
    const ids = new Set(doorEventIds(invites));
    const list = events.filter((e) => ids.has(e.id) && e.status !== 'draft' && !isEventPast(e));
    const names = [...new Set(invites.filter((i) => i.status === 'accepted').map((i) => organizations.find((o) => o.id === i.organizationId)?.name))].filter(Boolean);
    return { rows: list, orgNames: names.join(', ') };
  }, [invites, events, organizations]);

  return (
    <View>
      <View style={styles.banner}>
        <View style={styles.bannerIcon}>
          <Icon name="scan" size={20} color={colors.primary} />
        </View>
        <View style={styles.flex}>
          <AppText variant="title">Door Manager</AppText>
          <AppText variant="caption" secondary numberOfLines={1}>
            {orgNames || 'Guest list · Scanner'}
          </AppText>
        </View>
        {doorOnly ? null : (
          <Pressable
            onPress={() => {
              haptic.selection();
              setDoorMode(false);
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Exit Door Manager mode">
            <AppText variant="captionMedium" color={colors.primary}>
              Exit
            </AppText>
          </Pressable>
        )}
      </View>

      {rows.length === 0 ? (
        <EmptyState
          icon="calendar-outline"
          title={remote.enabled && remote.loading ? 'Loading events…' : 'No events to scan'}
          message={remote.error ?? "Events you're assigned to as a Door Manager will show up here."}
        />
      ) : (
        rows.map((e) => <EventCard key={e.id} event={e} favoritable={false} onPress={() => router.push(`/organizer/event/${e.id}/door`)} />)
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: radius.pill, padding: 8, paddingRight: 18, marginBottom: 16 },
  bannerIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
});

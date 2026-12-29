import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED } from '@/api/config';
import { errorMessage } from '@/api/errors';
import { myEventsRemote } from '@/api/ext/organizerEvents';

import { EventCard } from '@/components/EventCard';
import { AppText, Button, EmptyState, Icon, IconButton, NestLogo, Screen, SegmentTabs } from '@/components/ui';
import type { EventItem } from '@/data/types';
import { inboxPath } from '@/features/chat/utils';
import { LocationSheet } from '@/features/home/components/LocationSheet';
import { useMyEvents } from '@/features/organizer/hooks';
import { useHasOrganization } from '@/features/organizer/organization/hasOrganization';
import { isEventPast, isEventUpcoming } from '@/lib/eventStatus';
import { useAuthStore, useEventsStore, useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { DoorManagerEvents } from '../../door-manager/components/DoorManagerEvents';

type Tab = 'upcoming' | 'draft' | 'past';

const TABS: { key: Tab; label: string }[] = [
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'draft', label: 'Drafts' },
  { key: 'past', label: 'Past' },
];

/** Tab membership by date, not stored status: a live event whose end date has passed is Past. */
const IN_TAB: Record<Tab, (e: EventItem) => boolean> = {
  upcoming: (e) => isEventUpcoming(e),
  draft: (e) => e.status === 'draft',
  past: (e) => e.status !== 'draft' && isEventPast(e),
};

/** GET /events/mine?tab= — drafts include events in review. */
const SERVER_TAB = { upcoming: 'live', draft: 'drafts', past: 'past' } as const;

const EMPTY: Record<Tab, { title: string; message: string }> = {
  upcoming: { title: 'No upcoming events', message: 'Publish an event and it will show up here for guests to discover.' },
  draft: { title: 'No drafts', message: 'Start creating an event — you can save it as a draft and finish later.' },
  past: { title: 'No past events', message: 'Events that have already happened will be archived here.' },
};

/** My Events tab — Upcoming / Drafts / Past events for the organizer's organizations. */
export function MyEventsScreen() {
  const router = useRouter();
  const locationLabel = useAuthStore((s) => s.locationLabel);
  const resetDraft = useOrganizerStore((s) => s.resetDraft);
  const doorMode = useOrganizerStore((s) => s.doorMode);
  const events = useMyEvents();
  const [tab, setTab] = useState<Tab>('upcoming');
  const [locationOpen, setLocationOpen] = useState(false);

  // API mode: each tab is the server's list (all my organizations), refreshed whenever the tab is shown.
  const [remoteIds, setRemoteIds] = useState<Partial<Record<Tab, string[]>>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const allEvents = useEventsStore((s) => s.events);
  const load = useCallback(
    (t: Tab) => {
      if (!API_ENABLED) return;
      setLoading(true);
      myEventsRemote(SERVER_TAB[t])
        .then((r) => {
          setRemoteIds((m) => ({ ...m, [t]: r.ids }));
          setLoadError(null);
        })
        .catch((e) => setLoadError(errorMessage(e)))
        .finally(() => setLoading(false));
    },
    [],
  );
  useFocusEffect(
    useCallback(() => {
      if (!doorMode) load(tab);
    }, [load, tab, doorMode]),
  );

  const rows = useMemo(() => {
    if (!API_ENABLED) return events.filter(IN_TAB[tab]);
    const ids = remoteIds[tab];
    if (!ids) return [];
    const byId = new Map(allEvents.map((e) => [e.id, e]));
    return ids.map((id) => byId.get(id)).filter((e): e is EventItem => !!e);
  }, [events, allEvents, remoteIds, tab]);
  const firstLoad = API_ENABLED && !remoteIds[tab] && (loading || !loadError);

  // An event belongs to an organization: without one, the same button creates the organization first.
  const hasOrganization = useHasOrganization();
  const createEvent = () => {
    if (!hasOrganization) {
      router.push('/organizer/create-organization');
      return;
    }
    resetDraft();
    router.push('/organizer/create-event');
  };

  return (
    <Screen padded withTabBar scroll>
      <View style={styles.headerRow}>
        <NestLogo size={34} />
        <Pressable onPress={() => setLocationOpen(true)} style={styles.location} hitSlop={8}>
          <View style={styles.locationCaption}>
            <Icon name="location-outline" size={14} color={colors.textSecondary} />
            <AppText variant="caption" secondary>
              Your location
            </AppText>
          </View>
          <View style={styles.locationRow}>
            <AppText variant="title" numberOfLines={1} style={styles.locationText}>
              {locationLabel}
            </AppText>
            <Icon name="chevron-down" size={16} color={colors.white} />
          </View>
        </Pressable>
        <View style={styles.actions}>
          {doorMode ? null : (
            <IconButton name="add" iconSize={24} onPress={createEvent} accessibilityLabel={hasOrganization ? 'Create event' : 'Create organization'} />
          )}
          <IconButton name="chatbubble-ellipses-outline" onPress={() => router.navigate(inboxPath() as never)} accessibilityLabel="Messages" />
        </View>
      </View>

      {doorMode ? (
        // Accepted Team Invitation: only the assigned events, each opening View Event - Door Manager.
        <DoorManagerEvents />
      ) : (
        <>
      <SegmentTabs items={TABS} value={tab} onChange={setTab} style={styles.tabs} />

      {firstLoad ? (
        <ActivityIndicator color={colors.primary} style={styles.loader} />
      ) : rows.length === 0 && loadError ? (
        <View>
          <EmptyState icon="cloud-offline-outline" title="Couldn't load events" message={loadError} />
          <Button title="Try again" onPress={() => load(tab)} fullWidth={false} style={styles.emptyCta} />
        </View>
      ) : rows.length === 0 ? (
        <View>
          <EmptyState icon="calendar-outline" title={EMPTY[tab].title} message={EMPTY[tab].message} />
          {tab !== 'past' ? (
            <Button title={hasOrganization ? 'Create event' : 'Create Organization'} onPress={createEvent} fullWidth={false} style={styles.emptyCta} />
          ) : null}
        </View>
      ) : (
        rows.map((e) => <EventCard key={e.id} event={e} favoritable={false} onPress={() => router.push(`/organizer/event/${e.id}`)} />)
      )}
        </>
      )}

      <LocationSheet visible={locationOpen} onClose={() => setLocationOpen(false)} />
    </Screen>
  );
}

export default MyEventsScreen;

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 64, marginBottom: 12 },
  location: { flex: 1, gap: 2 },
  locationCaption: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  locationText: { flexShrink: 1 },
  actions: { flexDirection: 'row', gap: 8 },
  tabs: { marginBottom: 16 },
  emptyCta: { alignSelf: 'center', paddingHorizontal: 32 },
  loader: { marginTop: 40 },
});

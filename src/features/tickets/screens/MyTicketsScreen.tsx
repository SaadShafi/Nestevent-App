import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { refreshMyTicketsRemote } from '@/api/ext/guest';
import { EventCard } from '@/components/EventCard';
import { TabHeader, useAppDrawer } from '@/components/navigation/AppDrawer';
import { AppText, Button, EmptyState, Icon, IconButton, Screen, SegmentTabs } from '@/components/ui';
import type { EventItem } from '@/data/types';
import { isEventPast } from '@/lib/eventStatus';
import { haptic } from '@/lib/haptics';
import { useAuthStore, useEventsStore, useReviewsStore, useTicketsStore } from '@/store';
import { colors, radius } from '@/theme';

import { inboxPath } from '../../chat/utils';
import { tabPath } from '../../home/utils';
import { STAR_ON } from '../../reviews/components/StarRating';

type Tab = 'upcoming' | 'past';
const TABS: { key: Tab; label: string }[] = [
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'past', label: 'Past' },
];

export function MyTicketsScreen() {
  const router = useRouter();
  const { openDrawer, drawer } = useAppDrawer();
  const browseMode = useAuthStore((s) => s.browseMode);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const myTickets = useTicketsStore((s) => s.myTickets);
  const events = useEventsStore((s) => s.events);
  const reviews = useReviewsStore((s) => s.reviews);
  const [tab, setTab] = useState<Tab>('upcoming');

  const isBrowse = browseMode && !isAuthenticated;

  // API mode: GET /tickets/me + /orders/me on every visit (and pull-to-refresh), plus any missing events.
  const [loading, setLoading] = useState(API_ENABLED && myTickets.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    async (pull = false) => {
      if (!API_ENABLED || !isAuthenticated) {
        setLoading(false);
        return;
      }
      if (pull) setRefreshing(true);
      try {
        await refreshMyTicketsRemote();
        setError(null);
      } catch (e) {
        setError(errorMessage(e, 'Could not load your tickets'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isAuthenticated],
  );
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const rows = useMemo(() => {
    const seen = new Set<string>();
    const out: { event: EventItem }[] = [];
    myTickets.forEach((t) => {
      if (seen.has(t.eventId)) return;
      const event = events.find((e) => e.id === t.eventId);
      if (!event) return;
      seen.add(t.eventId);
      // Ended events move to Past by date, whatever their stored status says.
      if ((tab === 'past') === isEventPast(event)) out.push({ event });
    });
    // Upcoming: soonest first. Past: most recent first.
    const dir = tab === 'upcoming' ? 1 : -1;
    return out.sort((a, b) => dir * (new Date(a.event.startDate).getTime() - new Date(b.event.startDate).getTime()));
  }, [myTickets, events, tab]);

  const header = (
    <TabHeader
      onMenu={openDrawer}
      right={
        <>
          <IconButton name="search-outline" onPress={() => router.push(tabPath('search'))} accessibilityLabel="Search" />
          <IconButton name="chatbubble-ellipses-outline" onPress={() => router.navigate(inboxPath() as never)} accessibilityLabel="Messages" />
        </>
      }
    />
  );

  if (isBrowse) {
    return (
      <Screen withTabBar glow>
        {header}
        <View style={styles.center}>
          <EmptyState icon="ticket-outline" title="Sign in to see your tickets" message="Your purchased tickets and QR codes live here." />
          <Button title="Sign In" variant="white" fullWidth={false} onPress={() => router.push('/(auth)/login')} />
        </View>
        {drawer}
      </Screen>
    );
  }

  return (
    <Screen
      withTabBar
      scroll
      glow={rows.length === 0}
      scrollProps={API_ENABLED ? { refreshControl: <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary} /> } : undefined}>
      {header}
      <SegmentTabs items={TABS} value={tab} onChange={setTab} style={styles.tabs} />
      {loading && rows.length === 0 ? (
        <ActivityIndicator color={colors.primary} style={styles.loading} />
      ) : error && rows.length === 0 ? (
        <View style={styles.center}>
          <EmptyState icon="cloud-offline-outline" title="Couldn't load your tickets" message={error} />
          <Button title="Try Again" variant="white" fullWidth={false} onPress={() => void load()} />
        </View>
      ) : rows.length === 0 ? (
        <EmptyState
          icon="ticket-outline"
          title={tab === 'upcoming' ? 'No upcoming tickets' : 'No past tickets'}
          message={tab === 'upcoming' ? 'Grab a ticket from an event to see it here.' : 'Events you attended will show up here.'}
        />
      ) : (
        rows.map(({ event }) => {
          const open = () => {
            haptic.light();
            router.push(`/event/${event.id}`);
          };
          if (tab === 'upcoming') return <EventCard key={event.id} event={event} onPress={open} />;
          const myReview = reviews.find((r) => r.eventId === event.id && r.authorId === 'me');
          return (
            <View key={event.id} style={styles.pastItem}>
              <View>
                <EventCard event={event} onPress={open} height={400} style={styles.pastCard} />
                <View style={styles.endedChip} pointerEvents="none">
                  <Icon name="checkmark-done" size={14} color={colors.white} />
                  <AppText variant="captionMedium">Ended</AppText>
                </View>
              </View>
              {myReview ? (
                <Pressable
                  onPress={() => {
                    haptic.light();
                    router.push({ pathname: '/event/[id]/reviews', params: { id: event.id } });
                  }}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.reviewed, pressed && styles.pressed]}>
                  <AppText variant="bodyMedium">View your review</AppText>
                  <View style={styles.reviewedRating}>
                    <Icon name="star" size={16} color={STAR_ON} />
                    <AppText variant="title">{myReview.rating}</AppText>
                    <Icon name="chevron-forward" size={16} color={colors.textSecondary} />
                  </View>
                </Pressable>
              ) : (
                <Button
                  title="Leave a Review"
                  variant="white"
                  size="md"
                  left={<Icon name="star-outline" size={18} color={colors.textInverse} />}
                  onPress={() => router.push({ pathname: '/event/[id]/review', params: { id: event.id } })}
                />
              )}
            </View>
          );
        })
      )}
      {drawer}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: { marginBottom: 16 },
  center: { alignItems: 'center', paddingTop: 40 },
  loading: { marginTop: 48 },
  pastItem: { marginBottom: 24, gap: 10 },
  pastCard: { marginBottom: 0, opacity: 0.6 },
  endedChip: {
    position: 'absolute',
    top: 18,
    left: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  reviewed: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  reviewedRating: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pressed: { opacity: 0.8 },
});

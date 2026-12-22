import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { API_ENABLED } from '@/api';

import { EventCard } from '@/components/EventCard';
import { GradientHeader } from '@/components/GradientHeader';
import { HeaderGlassButton, HomeHeaderBar } from '@/components/HomeHeaderBar';
import { useAppDrawer } from '@/components/navigation/AppDrawer';
import { FigmaIcon } from '@/components/icons/FigmaIcon';
import { AppText, Button, EmptyState, Screen, SearchBar, SectionHeader, SegmentTabs } from '@/components/ui';
import { CATEGORIES } from '@/data/mock';
import { isEventUpcoming } from '@/lib/eventStatus';
import { haptic } from '@/lib/haptics';
import { selectHasUnreadNotifications, useAuthStore, useChatStore, useEventsStore } from '@/store';
import { colors, layout } from '@/theme';
import { locationText } from '@/lib/location';

import { LocationSheet } from '../components/LocationSheet';
import { OrganizerRail } from '../components/OrganizerRail';
import { useDiscovery } from '../useDiscovery';
import { tabPath } from '../utils';

export function HomeScreen() {
  const router = useRouter();
  const browseMode = useAuthStore((s) => s.browseMode);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const locationLabel = useAuthStore((s) => s.locationLabel);
  const hasUnread = useChatStore(selectHasUnreadNotifications);
  const refreshUnreadCounts = useChatStore((s) => s.refreshUnreadCounts);
  const events = useEventsStore((s) => s.events);
  const organizations = useEventsStore((s) => s.organizations);

  // API mode: the tabs are the discovery lists (For You, Featured, Following, Tonight) + server categories.
  const [category, setCategory] = useState(API_ENABLED ? 'foryou' : 'All');
  const discovery = useDiscovery(category);
  const [locationOpen, setLocationOpen] = useState(false);

  const isBrowse = browseMode && !isAuthenticated;

  // Badges: realtime keeps them live; this catches up when the socket was away.
  useFocusEffect(
    useCallback(() => {
      if (API_ENABLED && isAuthenticated) void refreshUnreadCounts().catch(() => undefined);
    }, [isAuthenticated, refreshUnreadCounts]),
  );

  // Home only promotes what guests can still attend: completed events drop out once their end date passes.
  const visibleEvents = useMemo(() => events.filter((e) => isEventUpcoming(e)), [events]);

  const categoryItems = useMemo(
    () =>
      API_ENABLED
        ? discovery.tabs.map((t) => ({ key: t.key, label: t.label }))
        : CATEGORIES.map((c) => {
        if (c === 'All') return { key: c, label: c };
        const count = visibleEvents.filter((e) => e.genre === c).length;
        return count > 0 ? { key: c, label: c, count } : { key: c, label: c };
      }),
    [visibleEvents, discovery.tabs],
  );

  const filtered = useMemo(() => {
    if (API_ENABLED) {
      const byId = new Map(visibleEvents.map((e) => [e.id, e]));
      return discovery.ids.map((id) => byId.get(id)).filter((e): e is NonNullable<typeof e> => !!e);
    }
    return category === 'All' ? visibleEvents : visibleEvents.filter((e) => e.genre === category);
  }, [visibleEvents, category, discovery.ids]);

  const railOrganizations = useMemo(() => {
    if (!API_ENABLED || !discovery.orgIds) return organizations;
    const byId = new Map(organizations.map((o) => [o.id, o]));
    return discovery.orgIds.map((id) => byId.get(id)).filter((o): o is NonNullable<typeof o> => !!o);
  }, [organizations, discovery.orgIds]);

  const { openDrawer } = useAppDrawer();

  const goSearch = (params?: Record<string, string>) => {
    haptic.light();
    router.push({ pathname: tabPath('search'), params });
  };

  const header = (
    <GradientHeader>
      <HomeHeaderBar
        onLogoPress={isBrowse ? undefined : openDrawer}
        caption="You location"
        location={isBrowse ? undefined : locationText(locationLabel)}
        onLocationPress={() => setLocationOpen(true)}
        right={
          <>
            {/* Search is no longer a tab — this button is its entry point, so it shows in browse mode too. */}
            <HeaderGlassButton onPress={() => goSearch()} accessibilityLabel="Search">
              <FigmaIcon name="search" size={21} color={colors.white} />
            </HeaderGlassButton>
            <HeaderGlassButton onPress={() => router.push(isBrowse ? '/(auth)/login' : '/notifications')} accessibilityLabel="Notifications" badge={!isBrowse && hasUnread}>
              <FigmaIcon name="bell" size={20} color={colors.white} />
            </HeaderGlassButton>
          </>
        }
      />
      {isBrowse ? (
        <AppText variant="display" style={styles.browseTitle}>
          Browse Mode{'\n'}For You
        </AppText>
      ) : (
        <Pressable onPress={() => goSearch({ q: '' })} style={styles.searchWrap}>
          <SearchBar tone="glass" editable={false} pointerEvents="none" />
        </Pressable>
      )}
    </GradientHeader>
  );

  return (
    <Screen
      padded={false}
      withTabBar
      scroll
      edges={[]}
      header={header}
      scrollProps={API_ENABLED ? { refreshControl: <RefreshControl refreshing={discovery.refreshing} onRefresh={() => void discovery.refresh()} tintColor={colors.primary} /> } : undefined}>
      <View style={styles.section}>
        <SectionHeader
          title="Top Organizer Event"
          actionLabel={isBrowse ? undefined : 'View all'}
          onAction={() => goSearch({ filter: 'Organizations' })}
        />
      </View>
      <OrganizerRail organizations={railOrganizations} />

      <View style={styles.section}>
        <SectionHeader title="Explore Event" actionLabel={isBrowse ? undefined : 'View all'} onAction={() => goSearch({ filter: 'Events' })} />
      </View>
      <SegmentTabs variant="orange" scrollable items={categoryItems} value={API_ENABLED ? discovery.tab.key : category} onChange={setCategory} style={styles.tabs} />

      <View style={styles.list}>
        {API_ENABLED && discovery.loading ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : API_ENABLED && discovery.error ? (
          <View style={styles.center}>
            <EmptyState icon="cloud-offline-outline" title="Couldn't load events" message={discovery.error} />
            <Button title="Try Again" variant="white" fullWidth={false} onPress={() => void discovery.retry()} />
          </View>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon="calendar-outline"
            title="No events yet"
            message={
              API_ENABLED && discovery.tab.source === 'following'
                ? 'Follow organizers to see their upcoming events here.'
                : API_ENABLED && discovery.tab.source === 'tonight'
                  ? 'Nothing on tonight nearby. Check back later.'
                  : 'Try another category or check back soon.'
            }
          />
        ) : (
          filtered.map((e) => <EventCard key={e.id} event={e} />)
        )}
        {API_ENABLED && !discovery.loading && discovery.hasMore && filtered.length > 0 ? (
          <Button title="Load more" variant="surface" size="md" loading={discovery.loadingMore} onPress={() => void discovery.loadMore()} style={styles.more} />
        ) : null}
      </View>

      <LocationSheet visible={locationOpen} onClose={() => setLocationOpen(false)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  browseTitle: { marginTop: 24, marginBottom: 4 },
  searchWrap: { marginTop: 18 },
  section: { paddingHorizontal: layout.screenPadding, marginTop: 8 },
  tabs: { paddingHorizontal: layout.screenPadding, paddingBottom: 16 },
  list: { paddingHorizontal: layout.screenPadding },
  loading: { marginVertical: 40 },
  center: { alignItems: 'center' },
  more: { marginBottom: 16 },
});

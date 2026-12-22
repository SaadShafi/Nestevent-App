import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import {
  API_ENABLED,
  filterEventsRemote,
  hydrateTonight,
  searchEventsRemote,
  searchOrganizationsRemote,
  searchUsersPage,
  type EventFilterQuery,
  type SearchPage,
} from '@/api';
import { EventCard } from '@/components/EventCard';
import { HeaderGlassButton, HomeHeaderBar } from '@/components/HomeHeaderBar';
import { FigmaIcon } from '@/components/icons/FigmaIcon';
import { useAppDrawer } from '@/components/navigation/AppDrawer';
import { AppText, Button, EmptyState, Header, Icon, Screen, SearchBar, SegmentTabs } from '@/components/ui';
import { USERS, findUser } from '@/data/mock';
import type { EventItem, Organization, User } from '@/data/types';
import { formatCompact } from '@/lib/format';
import { isEventPast, isEventUpcoming } from '@/lib/eventStatus';
import { haptic } from '@/lib/haptics';
import { DEFAULT_COORDS, distanceKm, locationText } from '@/lib/location';
import { FILTER_DISTANCE_MAX, FILTER_PRICE_MAX, selectHasUnreadNotifications, useAuthStore, useChatStore, useEventsStore, type EventFilters } from '@/store';
import { colors, fonts } from '@/theme';

import { LocationSheet } from '../../home/components/LocationSheet';
import { OrgCard } from '../components/OrgCard';
import { UserRow, type SearchPerson } from '../components/UserRow';

type Quick = 'Events' | 'Organizations' | 'Users' | 'Tonight';
type Chip = Quick | '';

const QUICK: { key: Chip; label: string }[] = [
  { key: 'Events', label: 'Events' },
  { key: 'Organizations', label: 'Organizations' },
  { key: 'Users', label: 'Users' },
  { key: 'Tonight', label: 'Tonight' },
];

const isQuick = (v: unknown): v is Quick => v === 'Events' || v === 'Organizations' || v === 'Users' || v === 'Tonight';

const sameDay = (iso: string, ref: Date) => {
  const d = new Date(iso);
  return d.getFullYear() === ref.getFullYear() && d.getMonth() === ref.getMonth() && d.getDate() === ref.getDate();
};

const matches = (q: string, ...fields: (string | undefined)[]) =>
  q.length === 0 || fields.some((f) => f?.toLowerCase().includes(q));

const personFromUser = (u: User): SearchPerson => ({
  id: u.id,
  name: u.displayName,
  avatar: u.avatar,
  kind: 'people',
  meta: `${u.mutualFriends ?? 0} Mutual Friends`,
});

/** API rows: "N mutual" (H2) when there are mutual followers, else the follower count. */
const personFromRemoteUser = (u: User): SearchPerson => ({
  id: u.id,
  name: u.displayName,
  avatar: u.avatar,
  kind: 'people',
  meta: u.mutualFriends ? `${u.mutualFriends} mutual` : `${formatCompact(u.followers)} followers`,
});

/** Server search results accumulated page by page. */
type Paged<T> = SearchPage<T> & { page: number };
const appendPage = <T,>(prev: Paged<T> | null, next: SearchPage<T>, page: number): Paged<T> => ({
  items: page === 1 || !prev ? next.items : [...prev.items, ...next.items.filter((x) => !prev.items.includes(x))],
  hasMore: next.hasMore,
  page,
});

/** Local calendar day of an ISO date as YYYY-MM-DD (GET /events `date`). */
const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * API mode: Filter screen → GET /events query. Full slider ranges mean "no limit" and are not sent. The distance
 * band is centred on the filter location (GPS / geocoded) or, with no location typed, on the user's location.
 */
function toFilterQuery(f: EventFilters, q: string, myCoords: { latitude: number; longitude: number } | null): EventFilterQuery {
  const place = f.location.trim();
  const centre = f.locationCoords ?? (place ? null : myCoords);
  const limitedMax = f.distanceMax < FILTER_DISTANCE_MAX;
  return {
    q,
    date: f.date ? localDay(f.date) : undefined,
    priceMin: f.priceMin > 0 ? f.priceMin : undefined,
    priceMax: f.priceMax < FILTER_PRICE_MAX ? f.priceMax : undefined,
    origin: centre ? { lat: centre.latitude, lng: centre.longitude } : null,
    // A chosen place with no distance limit still means "around there": the widest radius the server allows.
    radiusKm: limitedMax ? f.distanceMax : f.locationCoords ? FILTER_DISTANCE_MAX : undefined,
    radiusMinKm: f.distanceMin > 0 ? f.distanceMin : undefined,
    city: place && !f.locationCoords ? place.split(',')[0]!.trim() : undefined,
  };
}

const personFromOrg = (o: Organization): SearchPerson => ({
  id: o.id,
  name: o.name,
  avatar: o.logo,
  kind: 'promoter',
  meta: `${formatCompact(o.followers)} followers`,
});

export function SearchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ q?: string; filter?: string; results?: string }>();
  const events = useEventsStore((s) => s.events);
  const organizations = useEventsStore((s) => s.organizations);
  const recentSearches = useEventsStore((s) => s.recentSearches);
  const recentPeople = useEventsStore((s) => s.recentPeople);
  const addRecentSearch = useEventsStore((s) => s.addRecentSearch);
  const filters = useEventsStore((s) => s.filters);
  const resetFilters = useEventsStore((s) => s.resetFilters);
  const myCoords = useAuthStore((s) => s.coords);
  const locationLabel = useAuthStore((s) => s.locationLabel);
  const hasUnread = useChatStore(selectHasUnreadNotifications);
  const { openDrawer, drawer } = useAppDrawer();
  const [locationOpen, setLocationOpen] = useState(false);

  const fromFilter = params.results === '1';
  const [query, setQuery] = useState(params.q ?? '');
  const [chip, setChip] = useState<Chip>(() => {
    if (fromFilter) return filters.category;
    return isQuick(params.filter) ? params.filter : 'Events';
  });
  const [applyFilters, setApplyFilters] = useState(fromFilter);
  const [searchFocused, setSearchFocused] = useState(false);
  /** API mode: ids / users returned by the server search for the current query (null until the first reply). */
  const [remoteEvents, setRemoteEvents] = useState<Paged<string> | null>(null);
  const [remoteOrgs, setRemoteOrgs] = useState<Paged<string> | null>(null);
  const [remoteUsers, setRemoteUsers] = useState<Paged<User> | null>(null);
  /** API mode "Filter Result": GET /events with the filter limits (null while loading). */
  const [remoteFiltered, setRemoteFiltered] = useState<Paged<string> | null>(null);
  const [filterError, setFilterError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  /** Bumped per query / tab so a late page from an older search is dropped. */
  const searchGen = useRef(0);

  // Re-sync when navigated to again with different params (tab screens stay mounted).
  useEffect(() => {
    if (params.q != null) setQuery(params.q);
    if (fromFilter) {
      setChip(filters.category);
      setApplyFilters(true);
    } else if (isQuick(params.filter)) {
      setChip(params.filter);
      setApplyFilters(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.q, params.filter, params.results]);

  const q = query.trim().toLowerCase();
  // Opening the tab lands on Quick filters; recent searches show while the empty search field is focused.
  const showRecent = searchFocused && q.length === 0 && !applyFilters;
  const active: Quick = chip === '' ? 'Events' : chip;

  // Server search (H1): events (typed query), organizations, users (2+ chars) and Tonight (lat+lng together).
  const fetchPage = useCallback(
    async (page: number, gen: number) => {
      const coords = myCoords ? { lat: myCoords.latitude, lng: myCoords.longitude } : null;
      const current = () => gen === searchGen.current;
      if (applyFilters && active === 'Events') {
        if (page === 1) {
          setRemoteFiltered(null);
          setFilterError(false);
        }
        try {
          const r = await filterEventsRemote(toFilterQuery(filters, q, myCoords), page);
          if (current()) setRemoteFiltered((p) => appendPage(p, r, page));
        } catch (e) {
          if (current() && page === 1) setFilterError(true);
          throw e;
        }
      } else if (active === 'Organizations') {
        const r = await searchOrganizationsRemote(q, page);
        if (current()) setRemoteOrgs((p) => appendPage(p, r, page));
      } else if (active === 'Users') {
        const r = await searchUsersPage(q, page);
        if (current()) setRemoteUsers((p) => appendPage(p, r, page));
      } else if (active === 'Tonight') {
        await hydrateTonight(coords);
      } else if (q) {
        const r = await searchEventsRemote(q, page, coords);
        if (current()) setRemoteEvents((p) => appendPage(p, r, page));
      } else {
        setRemoteEvents(null);
      }
    },
    [q, active, myCoords, applyFilters, filters],
  );

  useEffect(() => {
    if (!API_ENABLED) return;
    const gen = ++searchGen.current;
    const t = setTimeout(() => void fetchPage(1, gen).catch(() => undefined), 300);
    return () => clearTimeout(t);
  }, [fetchPage]);

  const remotePage =
    active === 'Organizations'
      ? remoteOrgs
      : active === 'Users'
        ? remoteUsers
        : active === 'Events' && applyFilters
          ? remoteFiltered
          : active === 'Events' && q
            ? remoteEvents
            : null;
  const loadMore = () => {
    if (!remotePage?.hasMore || loadingMore) return;
    setLoadingMore(true);
    fetchPage(remotePage.page + 1, searchGen.current)
      .catch(() => undefined)
      .finally(() => setLoadingMore(false));
  };

  const orgName = (id: string) => organizations.find((o) => o.id === id)?.name;

  const matchesEvent = (e: EventItem) =>
    matches(q, e.title, e.subtitle, e.city, e.genre, e.category, e.venueName, orgName(e.organizationId));

  const eventResults = useMemo<EventItem[]>(() => {
    const now = new Date();
    // Upcoming only — past events get their own section below a typed search.
    let list: EventItem[];
    if (API_ENABLED && applyFilters && active === 'Events') {
      // The server already applied every filter (price, date, distance, place).
      const byId = new Map(events.map((e) => [e.id, e]));
      return (remoteFiltered?.items ?? []).map((id) => byId.get(id)).filter((e): e is EventItem => !!e);
    }
    if (API_ENABLED && q && active === 'Events' && remoteEvents) {
      const byId = new Map(events.map((e) => [e.id, e]));
      list = remoteEvents.items.map((id) => byId.get(id)).filter((e): e is EventItem => !!e);
    } else {
      list = events.filter((e) => isEventUpcoming(e) && matchesEvent(e));
    }
    if (active === 'Tonight') list = list.filter((e) => sameDay(e.startDate, now));
    if (applyFilters) {
      list = list.filter((e) => e.priceFrom >= filters.priceMin && e.priceFrom <= filters.priceMax);
      if (filters.date) list = list.filter((e) => sameDay(e.startDate, new Date(filters.date as string)));
      // Distance from the user's location (falls back to the app's default city); events without coords are kept.
      const origin = myCoords ?? DEFAULT_COORDS;
      list = list.filter((e) => {
        if (!e.coords) return true;
        const d = distanceKm(origin, e.coords);
        return d >= filters.distanceMin && d <= filters.distanceMax;
      });
      // Location text: loose match against the event's city / address so "Celina, Delaware" still narrows results.
      const loc = filters.location.trim().toLowerCase();
      if (loc) {
        const tokens = loc.split(/[,\s]+/).filter((t) => t.length > 2);
        const byCity = list.filter((e) => tokens.some((t) => `${e.city} ${e.address} ${e.country}`.toLowerCase().includes(t)));
        if (byCity.length) list = byCity;
      }
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, organizations, q, active, applyFilters, filters, myCoords, remoteEvents, remoteFiltered]);

  /** Completed events matching a typed query, listed separately from upcoming results. */
  const pastResults = useMemo<EventItem[]>(
    () => (q.length && active === 'Events' && !applyFilters ? events.filter((e) => e.status !== 'draft' && isEventPast(e) && matchesEvent(e)) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [events, organizations, q, active, applyFilters],
  );

  const orgResults = useMemo(() => {
    if (API_ENABLED && remoteOrgs) {
      const byId = new Map(organizations.map((o) => [o.id, o]));
      return remoteOrgs.items.map((id) => byId.get(id)).filter((o): o is Organization => !!o);
    }
    return organizations.filter((o) => matches(q, o.name, o.type, o.category, ...o.categories));
  }, [organizations, q, remoteOrgs]);

  const userResults = useMemo<SearchPerson[]>(() => {
    if (API_ENABLED) {
      // Server search needs 2+ characters; until then show nobody rather than mock people.
      return (remoteUsers?.items ?? []).map(personFromRemoteUser);
    }
    const people = USERS.filter((u) => u.kind !== 'promoter' && matches(q, u.displayName)).map(personFromUser);
    const promoters = organizations.filter((o) => matches(q, o.name)).map(personFromOrg);
    // Interleave so promoters sit among people like the Figma list.
    const out: SearchPerson[] = [];
    let pi = 0;
    people.forEach((p, i) => {
      out.push(p);
      if (i % 2 === 0 && pi < promoters.length) out.push(promoters[pi++]);
    });
    while (pi < promoters.length) out.push(promoters[pi++]);
    return out;
  }, [q, organizations, remoteUsers]);

  const recent = useMemo<SearchPerson[]>(
    () =>
      API_ENABLED
        ? // Snapshots taken when the person was opened — never the mock directory.
          recentPeople.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, kind: 'people' as const, meta: '' }))
        : recentSearches.map((id) => personFromUser(findUser(id))),
    [recentSearches, recentPeople],
  );

  const viewProfile = (p: SearchPerson) => {
    haptic.light();
    if (p.kind === 'promoter') router.push(`/organization/${p.id}`);
    else {
      addRecentSearch(p.id, API_ENABLED ? { id: p.id, name: p.name, avatar: p.avatar } : undefined);
      router.push(`/user/${p.id}`);
    }
  };

  const clearFilters = () => {
    haptic.selection();
    resetFilters();
    setApplyFilters(false);
    setChip('Events');
  };

  const filterSummary = (
    API_ENABLED
      ? [
          filters.location.trim(),
          filters.date ? new Date(filters.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null,
          filters.priceMin > 0 || filters.priceMax < FILTER_PRICE_MAX
            ? filters.priceMax < FILTER_PRICE_MAX
              ? `$${filters.priceMin}–$${filters.priceMax}`
              : `$${filters.priceMin}+`
            : null,
          filters.distanceMin > 0 || filters.distanceMax < FILTER_DISTANCE_MAX
            ? filters.distanceMax < FILTER_DISTANCE_MAX
              ? `${filters.distanceMin}–${filters.distanceMax} km`
              : `${filters.distanceMin}+ km`
            : null,
        ]
      : [
          filters.location.trim(),
          filters.date ? new Date(filters.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null,
          `$${filters.priceMin}–$${filters.priceMax}`,
          `${filters.distanceMin}–${filters.distanceMax} km`,
        ]
  )
    .filter(Boolean)
    .join(' · ') || 'Any location, date and price';

  const more =
    API_ENABLED && remotePage?.hasMore && (!applyFilters || active === 'Events') ? (
      <Button title="Load more" variant="surface" size="md" loading={loadingMore} onPress={loadMore} style={styles.more} />
    ) : null;

  const renderResults = () => {
    if (active === 'Organizations') {
      return orgResults.length ? (
        orgResults.map((o) => <OrgCard key={o.id} org={o} />)
      ) : (
        <EmptyState icon="business-outline" title="No organizations found" message="Try a different name or category." />
      );
    }
    if (active === 'Users') {
      return userResults.length ? (
        userResults.map((p) => <UserRow key={p.id} person={p} onView={() => viewProfile(p)} />)
      ) : (
        <EmptyState icon="people-outline" title="No users found" message="Check the spelling or try another name." />
      );
    }
    const past = pastResults.length ? (
      <>
        <AppText variant="h3" style={styles.label}>
          Past Events
        </AppText>
        {pastResults.map((e) => (
          <EventCard key={e.id} event={e} favoritable={false} />
        ))}
      </>
    ) : null;
    if (API_ENABLED && applyFilters && active === 'Events' && !remoteFiltered) {
      return filterError ? (
        <View>
          <EmptyState icon="cloud-offline-outline" title="Couldn't load events" message="Check your connection and try again." />
          <Button
            title="Try Again"
            variant="white"
            fullWidth={false}
            onPress={() => void fetchPage(1, ++searchGen.current).catch(() => undefined)}
            style={styles.retry}
          />
        </View>
      ) : (
        <ActivityIndicator color={colors.primary} style={styles.loading} />
      );
    }
    if (eventResults.length)
      return (
        <>
          {eventResults.map((e) => (
            <EventCard key={e.id} event={e} />
          ))}
          {past}
        </>
      );
    return (
      <View>
        <EmptyState
          icon={active === 'Tonight' ? 'moon-outline' : 'calendar-outline'}
          title={active === 'Tonight' ? 'Nothing on tonight' : applyFilters ? 'No events match your filters' : 'No events found'}
          message={
            applyFilters
              ? 'Try widening the price range or picking another date.'
              : active === 'Tonight'
                ? 'Check back later or browse upcoming events.'
                : 'Try another keyword or quick filter.'
          }
        />
        {past}
      </View>
    );
  };

  return (
    <Screen withTabBar scroll glow={showRecent || active === 'Users'}>
      {applyFilters ? (
        // "Filter Result" is a mode of the Search tab, not a pushed screen: back returns to plain search.
        <Header title="Filter Result" onBack={clearFilters} />
      ) : (
        // Figma Search tab: drawer button + location + bell (same bar as Home, on black).
        <View style={styles.topBar}>
          <HomeHeaderBar
            caption="You location"
            location={locationText(locationLabel)}
            onLocationPress={() => setLocationOpen(true)}
            left={
              <HeaderGlassButton dark onPress={openDrawer} accessibilityLabel="Open menu">
                <Icon name="menu-outline" size={22} color={colors.white} />
              </HeaderGlassButton>
            }
            right={
              <HeaderGlassButton dark onPress={() => router.push('/notifications')} accessibilityLabel="Notifications" badge={hasUnread}>
                <FigmaIcon name="bell" size={20} color={colors.white} />
              </HeaderGlassButton>
            }
          />
        </View>
      )}
      {!applyFilters ? (
        <SearchBar
          placeholder="Events, organizations or users"
          value={query}
          onChangeText={setQuery}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          onFilterPress={() => router.push('/filter')}
        />
      ) : null}

      {showRecent ? (
        <>
          <AppText variant="h3" style={styles.label}>
            Recent Search
          </AppText>
          {recent.length ? (
            recent.map((p) => <UserRow key={p.id} person={p} onView={() => viewProfile(p)} />)
          ) : (
            <EmptyState icon="time-outline" title="No recent searches" message="People you look up will show here." />
          )}
        </>
      ) : (
        <>
          {!applyFilters ? (
            <>
              <AppText style={[styles.label, styles.quickLabel]}>
                Quick filters
              </AppText>
              <SegmentTabs
                variant="orange"
                scrollable
                items={QUICK}
                value={chip}
                onChange={(k) => setChip(k)}
                style={styles.tabs}
              />
            </>
          ) : (
            <View style={styles.filterBar}>
              <View style={styles.flex}>
                <AppText variant="label">{active}</AppText>
                <AppText variant="caption" secondary numberOfLines={1}>
                  {filterSummary}
                </AppText>
              </View>
              <Button title="Edit" variant="surface" size="sm" fullWidth={false} onPress={() => router.push('/filter')} />
              <Button title="Clear" variant="outline" size="sm" fullWidth={false} onPress={clearFilters} />
            </View>
          )}
          {renderResults()}
          {more}
        </>
      )}
      <LocationSheet visible={locationOpen} onClose={() => setLocationOpen(false)} />
      {drawer}
    </Screen>
  );
}

const styles = StyleSheet.create({
  topBar: { marginTop: 8, marginBottom: 20 },
  label: { marginTop: 20, marginBottom: 12 },
  quickLabel: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22 },
  tabs: { paddingBottom: 20 },
  flex: { flex: 1 },
  more: { marginTop: 8, marginBottom: 16 },
  loading: { marginTop: 48 },
  retry: { alignSelf: 'center' },
  filterBar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, marginBottom: 16 },
});

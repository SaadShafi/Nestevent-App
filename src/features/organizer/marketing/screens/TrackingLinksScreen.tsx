import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  AppText,
  BottomSheet,
  Button,
  EmptyState,
  Header,
  Icon,
  IconButton,
  ListRow,
  MCIcon,
  Screen,
  SearchBar,
} from '@/components/ui';
import { syncTrackingLinks } from '@/api/ext/organizerBusiness';
import type { TrackingLink } from '@/data/types';
import { useMyEvents } from '@/features/organizer/hooks';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useEventsStore, useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { StatsRow } from '../../components/StatsRow';
import { formatMonthRange, formatNumber } from '../../utils';
import { MarketingEventCard } from '../components/MarketingEventCard';
import { TrackingLinkActions, useCopyTrackingLink } from '../components/TrackingLinkActions';
import { TrackingLinkCard } from '../components/TrackingLinkCard';
import { useRemoteSync } from '../useRemoteList';

type Sort = 'recent' | 'activity' | 'clicks' | 'sales' | 'revenue';
const SORTS: { key: Sort; label: string }[] = [
  { key: 'recent', label: 'Recent' },
  { key: 'activity', label: 'Last activity' },
  { key: 'clicks', label: 'Most clicks' },
  { key: 'sales', label: 'Most sales' },
  { key: 'revenue', label: 'Most revenue' },
];

type Range = 'all' | '7' | '30' | '90';
const RANGES: { key: Range; label: string }[] = [
  { key: 'all', label: 'All time' },
  { key: '7', label: 'Last 7 days' },
  { key: '30', label: 'Last 30 days' },
  { key: '90', label: 'Last 90 days' },
];

const DAY = 86_400_000;

/**
 * Tracking Link (per event, `?eventId=`): event summary, the event's link totals, search / date / sort,
 * and its links. Without an event param (legacy entry) it first asks which event to open.
 */
export function TrackingLinksScreen() {
  const { eventId } = useLocalSearchParams<{ eventId?: string }>();
  const event = useEventsStore((s) => (eventId ? s.events.find((e) => e.id === eventId) : undefined));
  if (!event) return <EventPicker />;
  return <EventTrackingLinks eventId={event.id} />;
}

function EventTrackingLinks({ eventId }: { eventId: string }) {
  const router = useRouter();
  const copy = useCopyTrackingLink();
  const event = useEventsStore((s) => s.events.find((e) => e.id === eventId))!;
  const allLinks = useOrganizerStore((s) => s.trackingLinks);
  const links = useMemo(() => allLinks.filter((l) => l.eventId === eventId), [allLinks, eventId]);
  // API mode: the event's links + lifetime totals (pagination.totals).
  const remote = useRemoteSync(() => syncTrackingLinks(eventId), [eventId], 'Could not load tracking links');

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [range, setRange] = useState<Range>('all');
  const [sheet, setSheet] = useState<'sort' | 'range' | null>(null);
  const [moreFor, setMoreFor] = useState<TrackingLink | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const since = range === 'all' ? 0 : Date.now() - Number(range) * DAY;
    const list = links.filter(
      (l) =>
        new Date(l.createdAt).getTime() >= since && (!q || l.name.toLowerCase().includes(q) || l.url.toLowerCase().includes(q)),
    );
    return [...list].sort((a, b) => {
      if (sort === 'clicks') return b.clicks - a.clicks;
      if (sort === 'sales') return b.sales - a.sales;
      if (sort === 'revenue') return b.revenue - a.revenue;
      // P5: links with no click or order yet go last.
      if (sort === 'activity') return (b.lastActivityAt ? Date.parse(b.lastActivityAt) : 0) - (a.lastActivityAt ? Date.parse(a.lastActivityAt) : 0);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [links, query, sort, range]);

  const totals = useMemo(
    () =>
      links.reduce((t, l) => ({ clicks: t.clicks + l.clicks, sales: t.sales + l.sales, revenue: t.revenue + l.revenue }), {
        clicks: 0,
        sales: 0,
        revenue: 0,
      }),
    [links],
  );
  const serverTotals = remote.result ?? null;
  const shown = serverTotals ?? totals;
  const conversion = serverTotals
    ? `${serverTotals.conversion.toFixed(1)}%`
    : totals.clicks > 0
      ? `${((totals.sales / totals.clicks) * 100).toFixed(1)}%`
      : '0%';

  const rangeLabel = range === 'all' ? 'All time' : formatMonthRange(new Date(Date.now() - Number(range) * DAY), new Date());
  const create = () => router.push(`/organizer/marketing/tracking-links/create?eventId=${eventId}`);

  return (
    <Screen scroll>
      {/* Custom row: the Create Link pill is wider than Header's side slot. */}
      <View style={styles.headerRow}>
        <IconButton
          name="chevron-back"
          onPress={() => router.back()}
          accessibilityLabel="Go back"
          backgroundColor={colors.surface}
        />
        <AppText variant="h3" numberOfLines={1} style={styles.flex}>
          Tracking Link
        </AppText>
        <Button
          title="Create Link"
          variant="white"
          size="sm"
          fullWidth={false}
          left={<Icon name="add" size={18} color={colors.textInverse} />}
          onPress={create}
        />
      </View>

      <MarketingEventCard event={event} style={styles.block} />

      <StatsRow
        style={styles.block}
        items={[
          {
            value: formatNumber(shown.clicks),
            label: 'Clicks',
            icon: (
              <TileIcon>
                <MCIcon name="cursor-default-click" size={15} color={colors.primary} />
              </TileIcon>
            ),
          },
          {
            value: formatNumber(shown.sales),
            label: 'Sales',
            icon: (
              <TileIcon>
                <Icon name="bag-handle" size={15} color={colors.primary} />
              </TileIcon>
            ),
          },
          {
            value: formatCurrency(shown.revenue),
            label: 'Revenue',
            icon: (
              <TileIcon>
                <Icon name="logo-usd" size={15} color={colors.primary} />
              </TileIcon>
            ),
          },
          {
            value: conversion,
            label: 'Conversion',
            icon: (
              <TileIcon>
                <MCIcon name="percent" size={15} color={colors.primary} />
              </TileIcon>
            ),
          },
        ]}
      />

      <View style={[styles.searchRow, styles.block]}>
        <SearchBar placeholder="Search tracking link..." value={query} onChangeText={setQuery} containerStyle={styles.flex} />
        <Pressable onPress={() => setSheet('range')} style={({ pressed }) => [styles.datePill, pressed && styles.pressed]}>
          <AppText variant="captionMedium" numberOfLines={1}>
            {rangeLabel}
          </AppText>
          <Icon name="calendar-outline" size={14} color={colors.text} />
        </Pressable>
      </View>

      <View style={styles.listHeader}>
        <AppText variant="label">All Tracking Links {links.length}</AppText>
        <Pressable onPress={() => setSheet('sort')} hitSlop={8} style={styles.sort}>
          <AppText variant="caption" secondary>
            Sort: <AppText variant="captionMedium">{SORTS.find((s) => s.key === sort)?.label.replace('Most ', '')}</AppText>
          </AppText>
          <Icon name="chevron-down" size={14} color={colors.text} />
        </Pressable>
      </View>

      {links.length === 0 ? (
        <>
          <EmptyState
            icon="link-outline"
            title={remote.enabled && remote.loading ? 'Loading tracking links…' : remote.error ? 'Could not load tracking links' : 'No tracking links yet'}
            message={remote.error ?? 'Create a link for Instagram, TikTok, Snapchat or any other channel to see which one sells tickets.'}
          />
          <Button title="Create Tracking Link" variant="white" onPress={create} />
        </>
      ) : filtered.length === 0 ? (
        <EmptyState icon="search-outline" title="No matching links" message="Try another name or date range." />
      ) : (
        filtered.map((l) => (
          <TrackingLinkCard
            key={l.id}
            link={l}
            onPress={() => router.push(`/organizer/marketing/tracking-links/${l.id}`)}
            onCopy={() => copy(l)}
            onMore={() => setMoreFor(l)}
          />
        ))
      )}

      <TrackingLinkActions link={moreFor} onClose={() => setMoreFor(null)} />

      <BottomSheet visible={sheet === 'sort'} onClose={() => setSheet(null)} title="Sort by">
        {SORTS.map((s) => (
          <ListRow
            key={s.key}
            title={s.label}
            right={s.key === sort ? <Icon name="checkmark" size={18} color={colors.primary} /> : undefined}
            onPress={() => {
              haptic.selection();
              setSort(s.key);
              setSheet(null);
            }}
          />
        ))}
      </BottomSheet>

      <BottomSheet visible={sheet === 'range'} onClose={() => setSheet(null)} title="Links created">
        {RANGES.map((r) => (
          <ListRow
            key={r.key}
            title={r.label}
            right={r.key === range ? <Icon name="checkmark" size={18} color={colors.primary} /> : undefined}
            onPress={() => {
              haptic.selection();
              setRange(r.key);
              setSheet(null);
            }}
          />
        ))}
      </BottomSheet>
    </Screen>
  );
}

/** Orange glyph on a round tile (Figma stat icons). */
function TileIcon({ children }: { children: ReactNode }) {
  return <View style={styles.round}>{children}</View>;
}

/** Legacy entry without `?eventId=`: pick which event's tracking links to open. */
function EventPicker() {
  const router = useRouter();
  const events = useMyEvents();
  const links = useOrganizerStore((s) => s.trackingLinks);

  return (
    <Screen scroll>
      <Header title="Tracking Link" />
      <AppText variant="body" secondary style={styles.block}>
        Tracking links belong to an event. Choose the event you want to promote.
      </AppText>
      {events.length === 0 ? (
        <EmptyState
          icon="calendar-outline"
          title="No events yet"
          message="Create an event first, then add tracking links to it."
        />
      ) : (
        events.map((e) => {
          const count = links.filter((l) => l.eventId === e.id).length;
          return (
            <View key={e.id} style={styles.pickRow}>
              <MarketingEventCard event={e} onPress={() => router.setParams({ eventId: e.id })} />
              <AppText variant="caption" muted style={styles.pickCount}>
                {count} tracking {count === 1 ? 'link' : 'links'}
              </AppText>
            </View>
          );
        })
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  block: { marginBottom: 16 },
  round: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  datePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    height: 48,
    maxWidth: 140,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14, height: 56, marginBottom: 8 },
  listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pickRow: { marginBottom: 14, gap: 6 },
  pickCount: { marginLeft: 4 },
});

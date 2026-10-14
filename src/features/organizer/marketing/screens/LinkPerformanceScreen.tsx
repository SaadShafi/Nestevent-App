import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { MultiLineChart } from '@/components/charts';
import { AppText, EmptyState, Header, Icon, Screen, SegmentTabs, useToast } from '@/components/ui';
import type { TrackingLink } from '@/data/types';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { formatNumber, shortTime } from '../../utils';
import { DELETE_RULE, TrackingLinkActions, useCopyTrackingLink } from '../components/TrackingLinkActions';
import { TrackingLinkCard } from '../components/TrackingLinkCard';

type Range = '7' | '30' | '90' | 'all';
const RANGES: { key: Range; label: string }[] = [
  { key: '7', label: '7D' },
  { key: '30', label: '30D' },
  { key: '90', label: '90D' },
  { key: 'all', label: 'All Time' },
];

const DAY = 86_400_000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Wed 24 Jun, 2026 09:20 AM" */
function stamp(iso: string) {
  const d = new Date(iso);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${d.getFullYear()} ${shortTime(d)}`;
}

/** Small deterministic PRNG so a link always draws the same mock curve. */
function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/**
 * Mock "Clicks & Sales" series for a range, derived from the link's lifetime totals (no per-day data exists yet).
 * Tickets sold are drawn on the clicks scale (÷ conversion) so both trends are readable on one axis.
 */
function buildSeries(link: TrackingLink, range: Range) {
  const now = Date.now();
  const ageDays = Math.max(1, Math.ceil((now - new Date(link.createdAt).getTime()) / DAY));
  const spanDays = range === 'all' ? ageDays : Math.min(Number(range), ageDays);
  const share = spanDays / ageDays;
  const buckets = range === '7' ? 7 : 6;

  const rand = seeded(`${link.id}-${range}`);
  const weights = Array.from({ length: buckets }, () => 0.5 + rand());
  const wSum = weights.reduce((a, b) => a + b, 0);
  const clicks = weights.map((w) => Math.round((link.clicks * share * w) / wSum));
  const salesW = weights.map((w) => w * (0.75 + rand() * 0.5));
  const sSum = salesW.reduce((a, b) => a + b, 0);
  const sales = salesW.map((w) => (link.sales * share * w) / sSum);
  const salesScale = link.sales > 0 ? link.clicks / link.sales : 1;

  const labels = Array.from({ length: buckets }, (_, i) => {
    const d = new Date(now - ((buckets - 1 - i) * spanDays * DAY) / Math.max(1, buckets - 1));
    if (range === '7') return DAYS[d.getDay()];
    if (range === '30') return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
    return MONTHS[d.getMonth()];
  });

  return {
    labels,
    clicks,
    salesScaled: sales.map((s) => s * salesScale),
    totals: {
      clicks: Math.round(link.clicks * share),
      sales: Math.round(link.sales * share),
      revenue: link.revenue * share,
    },
  };
}

/** Link Performance: link card, range chips, Clicks & Sales chart, Created / Last Activity, Delete. */
export function LinkPerformanceScreen() {
  const router = useRouter();
  const toast = useToast();
  const copy = useCopyTrackingLink();
  const { id } = useLocalSearchParams<{ id: string }>();
  const link = useOrganizerStore((s) => s.trackingLinks.find((l) => l.id === id));

  const [range, setRange] = useState<Range>('7');
  const [action, setAction] = useState<{ link: TrackingLink; mode: 'menu' | 'rename' | 'delete' } | null>(null);
  const data = useMemo(() => (link ? buildSeries(link, range) : null), [link, range]);
  // Set on delete: the link leaves the store before router.back() finishes, so skip the "not found" flash.
  const [deleted, setDeleted] = useState(false);

  if (deleted) return <Screen>{null}</Screen>;

  if (!link || !data) {
    return (
      <Screen>
        <Header title="Link Performance" />
        <EmptyState icon="link-outline" title="Tracking link not found" message="It may have been deleted." />
      </Screen>
    );
  }

  const hasSales = link.sales > 0;

  return (
    <Screen scroll>
      <Header title="Link Performance" />

      <TrackingLinkCard
        link={link}
        onCopy={() => copy(link)}
        onMore={() => setAction({ link, mode: 'menu' })}
        onRename={() => setAction({ link, mode: 'rename' })}
      />

      <SegmentTabs items={RANGES} value={range} onChange={setRange} variant="orange" scrollable style={styles.ranges} />

      <View style={styles.chartCard}>
        <AppText variant="title" style={styles.chartTitle}>
          Clicks & Sales
        </AppText>
        <MultiLineChart
          labels={data.labels}
          series={[
            { values: data.clicks, color: colors.chart1 },
            { values: data.salesScaled, color: colors.chart2, dashed: true },
          ]}
        />
        <View style={styles.chartFoot}>
          <View style={styles.flex}>
            <AppText variant="title">{formatCurrency(data.totals.revenue, { decimals: 2 })}</AppText>
            <AppText variant="caption" muted>
              {formatNumber(data.totals.clicks)} clicks · {formatNumber(data.totals.sales)} tickets
            </AppText>
          </View>
          <Legend color={colors.chart1} label="Clicks" />
          <Legend color={colors.chart2} label="Tickets Sold" />
        </View>
      </View>

      <View style={styles.metaRow}>
        <AppText variant="bodyMedium">Created</AppText>
        <AppText variant="body" secondary>
          {stamp(link.createdAt)}
        </AppText>
      </View>
      <View style={styles.metaRow}>
        <AppText variant="bodyMedium">Last Activity</AppText>
        <AppText variant="body" secondary>
          {link.lastActivityAt ? stamp(link.lastActivityAt) : 'No activity yet'}
        </AppText>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: hasSales }}
        onPress={() => {
          if (hasSales) {
            haptic.error();
            toast(DELETE_RULE, 'error');
            return;
          }
          haptic.light();
          setAction({ link, mode: 'delete' });
        }}
        style={({ pressed }) => [styles.deleteRow, hasSales && styles.disabled, pressed && styles.pressed]}>
        <Icon name="trash" size={22} color={colors.danger} />
        <View style={styles.flex}>
          <AppText variant="bodyMedium" color={colors.danger}>
            Delete Tracking Link
          </AppText>
          <AppText variant="caption" secondary>
            {hasSales ? `This link has ${formatNumber(link.sales)} sales. ${DELETE_RULE}` : DELETE_RULE}
          </AppText>
        </View>
        <Icon name="chevron-forward" size={20} color={colors.text} />
      </Pressable>

      <TrackingLinkActions
        link={action?.link ?? null}
        initial={action?.mode}
        onClose={() => setAction(null)}
        onDeleted={() => {
          setDeleted(true);
          router.back();
        }}
      />
    </Screen>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legend}>
      <View style={[styles.legendBox, { backgroundColor: color }]}>
        <Icon name="checkmark" size={9} color={colors.white} />
      </View>
      <AppText variant="caption">{label}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.55 },
  ranges: { marginTop: 4, marginBottom: 16 },
  chartCard: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    borderRadius: radius.md,
    padding: 14,
    marginBottom: 20,
  },
  chartTitle: { marginBottom: 12 },
  chartFoot: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendBox: { width: 12, height: 12, borderRadius: 3, alignItems: 'center', justifyContent: 'center' },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 16 },
  deleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 8,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
});

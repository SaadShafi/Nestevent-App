import { File, Paths } from 'expo-file-system';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Share, StyleSheet, View } from 'react-native';

import { errorMessage } from '@/api';
import { analyticsCsvRemote, lastDays } from '@/api/ext/organizerBusiness';
import { DonutChart, LineChart } from '@/components/charts';
import { AppText, BottomSheet, Button, Card, EmptyState, Header, Icon, IconButton, Screen, Select, StatCard, useToast } from '@/components/ui';
import { EventCard } from '@/components/EventCard';
import { useEvent } from '@/hooks/useEvent';
import { formatCurrency } from '@/lib/format';
import { colors, radius } from '@/theme';

import { StatIcon } from '../../components/StatsRow';
import { formatMonthRange, formatNumber } from '../../utils';
import { formatChange, useRemoteAnalytics } from '../useRemoteAnalytics';

const SLICE_COLORS = [colors.primaryLight, colors.chart2, colors.chart3, colors.chart1];
const shortDay = (date: string) => {
  const [, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]}`;
};

/** Monthly shape of the sales curve (share of the year's total per month). */
const SALES_SHAPE = [0.076, 0.116, 0.097, 0.062, 0.093, 0.057, 0.069, 0.102, 0.083, 0.052, 0.097, 0.096];
const SALES_LABELS = ['Jan', 'Mar', 'May', 'Jul'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type Order = 'order' | 'revenue' | 'tickets';
const ORDER_OPTIONS: { value: Order; label: string }[] = [
  { value: 'order', label: 'Orders' },
  { value: 'revenue', label: 'Revenue' },
  { value: 'tickets', label: 'Tickets' },
];

const RANGES = [
  { key: '30', label: 'Last 30 days', days: 30 },
  { key: '7', label: 'Last 7 days', days: 7 },
  { key: '90', label: 'Last 90 days', days: 90 },
];

/** Full analytics for one event: KPIs, sales line chart, ticket-type donut and summary. */
export function EventAnalyticsScreen() {
  const router = useRouter();
  const toast = useToast();
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const event = useEvent(eventId);
  const [exporting, setExporting] = useState(false);
  const [order, setOrder] = useState<Order>('order');
  const [rangeKey, setRangeKey] = useState('30');
  const [rangeOpen, setRangeOpen] = useState(false);
  const rangeDays = (RANGES.find((r) => r.key === rangeKey) ?? RANGES[0]).days;
  // API mode: GET /events/:id/analytics for the picked range.
  const remote = useRemoteAnalytics(eventId, rangeDays);

  if (!event) {
    return (
      <Screen>
        <Header title="Event Analytics" />
        <EmptyState icon="analytics-outline" title="Event not found" />
      </Screen>
    );
  }

  const r = remote.enabled ? remote.data : null;
  const stats = r
    ? { revenue: r.revenue, ticketsSold: r.tickets, pageVisits: r.views }
    : remote.enabled
      ? { revenue: 0, ticketsSold: 0, pageVisits: 0 }
      : (event.stats ?? { revenue: 24580, ticketsSold: 1245, pageVisits: 18352 });
  const range = RANGES.find((r) => r.key === rangeKey) ?? RANGES[0];
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - range.days);
  const conversion = r
    ? `${r.conversion.toFixed(1)}%`
    : stats.pageVisits > 0
      ? `${((stats.ticketsSold / stats.pageVisits) * 100).toFixed(1)}%`
      : '0%';

  // API mode never falls back to the demo split / curve / growth below — no data means loading, error or empty states.
  const demo = !remote.enabled;
  const general = Math.round(stats.revenue * 0.65);
  const vip = Math.round(stats.revenue * 0.2);
  const early = stats.revenue - general - vip;
  const typeTotal = r ? r.topTicketTypes.reduce((n, t) => n + t.revenue, 0) : 0;
  const slices = r
    ? r.topTicketTypes.slice(0, 4).map((t, i) => ({
        label: t.name,
        value: typeTotal > 0 ? Math.round((t.revenue / typeTotal) * 100) : 0,
        color: SLICE_COLORS[i % SLICE_COLORS.length]!,
        amountLabel: formatCurrency(t.revenue),
      }))
    : !demo
      ? []
      : [
        { label: 'General', value: 65, color: colors.primaryLight, amountLabel: formatCurrency(general) },
        { label: 'VIP', value: 20, color: colors.chart2, amountLabel: formatCurrency(vip) },
        { label: 'Early Birds', value: 15, color: colors.chart3, amountLabel: formatCurrency(early) },
      ];

  // Series for the line chart follows the selected metric; the lowest point is highlighted.
  const seriesTotal = order === 'revenue' ? stats.revenue : order === 'tickets' ? stats.ticketsSold : Math.round(stats.ticketsSold / 2.1);
  const points = r?.series ?? [];
  const series = r
    ? points.map((p) => (order === 'revenue' ? p.revenue : order === 'tickets' ? (p.tickets ?? 0) : (p.orders ?? 0)))
    : demo
      ? SALES_SHAPE.map((share) => Math.round(seriesTotal * share))
      : [];
  const seriesLabels = r
    ? [0, 1, 2, 3].map((i) => points[Math.round((i * (points.length - 1)) / 3)]).filter(Boolean).map((p) => shortDay(p!.date))
    : SALES_LABELS;
  const lowIndex = series.reduce((best, v, i) => (v < series[best]! ? i : best), 0);
  const lowValue = order === 'revenue' ? formatCurrency(series[lowIndex] ?? 0) : formatNumber(series[lowIndex] ?? 0);
  const metricLabel = order === 'revenue' ? 'revenue' : order === 'tickets' ? 'ticket sales' : 'orders';
  const lowWhen = r ? (points[lowIndex] ? shortDay(points[lowIndex]!.date) : '') : MONTHS[lowIndex];
  // X6: change vs the previous period of the same length (null when that period had nothing).
  const growth = r ? (order === 'revenue' ? r.change.revenue : order === 'tickets' ? r.change.tickets : r.change.orders) : demo ? 30 : null;

  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const csv = await analyticsCsvRemote(lastDays(range.days), event.id);
      const file = new File(Paths.cache, `analytics-${event.id}-${range.days}d.csv`);
      file.create({ overwrite: true });
      file.write(csv);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: 'Export analytics' });
      else await Share.share({ title: 'Analytics export', message: csv });
    } catch (e) {
      toast(errorMessage(e, 'Could not export analytics'), 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Screen scroll>
      <Header
        title="Event Analytics"
        right={
          remote.enabled ? (
            <IconButton name="download-outline" onPress={exportCsv} accessibilityLabel="Export analytics as CSV" />
          ) : undefined
        }
      />
      <EventCard event={event} height={320} favoritable={false} onPress={() => router.push(`/organizer/event/${event.id}`)} />

      <Pressable onPress={() => setRangeOpen(true)} style={({ pressed }) => [styles.rangePill, pressed && styles.pressed]}>
        <AppText variant="label">{formatMonthRange(start, end)}</AppText>
        <Icon name="calendar-outline" size={18} color={colors.text} />
      </Pressable>

      {remote.enabled && !r ? (
        remote.loading ? (
          <ActivityIndicator color={colors.primary} style={styles.loader} />
        ) : (
          <EmptyState icon="cloud-offline-outline" title="Couldn't load analytics" message={remote.error ?? 'Analytics are not available for this event yet.'} />
        )
      ) : (
      <>
      {remote.enabled && remote.error ? (
        <AppText variant="caption" secondary style={styles.cardCaption}>
          {remote.error}
        </AppText>
      ) : null}

      <View style={styles.stats}>
        <StatCard
          value={formatCurrency(stats.revenue)}
          label="Revenue"
          icon={
            <StatIcon>
              <Icon name="wallet-outline" size={15} color={colors.primary} />
            </StatIcon>
          }
        />
        <StatCard
          value={formatNumber(stats.ticketsSold)}
          label="Tickets"
          icon={
            <StatIcon>
              <Icon name="ticket-outline" size={15} color={colors.primary} />
            </StatIcon>
          }
        />
        <StatCard
          value={formatNumber(stats.pageVisits)}
          label="Page Visits"
          icon={
            <StatIcon>
              <Icon name="eye-outline" size={15} color={colors.primary} />
            </StatIcon>
          }
        />
      </View>

      <Select options={ORDER_OPTIONS} value={order} onChange={setOrder} sheetTitle="Chart metric" />

      <Card style={styles.card}>
        <AppText variant="h2">Sales Performance</AppText>
        <AppText variant="caption" secondary style={styles.cardCaption}>
          {formatMonthRange(start, end)}
        </AppText>
        {series.length > 1 ? (
          <LineChart
            values={series}
            labels={seriesLabels}
            highlightIndex={lowIndex}
            highlightLabel={`${lowValue}: Low ${metricLabel} ${r ? 'on' : 'in'} ${lowWhen}`}
          />
        ) : (
          <AppText variant="caption" secondary>
            No sales in this period yet.
          </AppText>
        )}
        {growth != null ? (
          <View style={styles.growth}>
            <AppText variant="h1" color={colors.primary}>
              {r ? formatChange(growth) : `${growth}%`}
            </AppText>
            <AppText variant="caption" secondary style={styles.flex}>
              {r
                ? `Your ${metricLabel} ${growth > 0 ? 'grew' : growth < 0 ? 'dropped' : 'held steady'} vs the previous ${range.days} days`
                : 'Your sales performance is 30% better compare to last month'}
            </AppText>
          </View>
        ) : null}
      </Card>

      <Card style={styles.card}>
        <AppText variant="h2">Top Tickets Types</AppText>
        <AppText variant="caption" secondary style={styles.cardCaption}>
          {formatMonthRange(start, end)}
        </AppText>
        {slices.length ? (
          <DonutChart slices={slices} />
        ) : (
          <AppText variant="caption" secondary>
            No ticket sales in this period yet.
          </AppText>
        )}
      </Card>

      <Card style={styles.card}>
        <AppText variant="h2" style={styles.summaryTitle}>
          Summary
        </AppText>
        <SummaryRow label="Total Revenue" value={formatCurrency(stats.revenue)} />
        <SummaryRow label="Total Tickets Sold" value={formatNumber(stats.ticketsSold)} />
        <SummaryRow label="Total Page Visits" value={formatNumber(stats.pageVisits)} />
        <SummaryRow label="Conversions Rate ( Tickets sold/ Visits )" value={conversion} />
      </Card>
      </>
      )}

      <BottomSheet visible={rangeOpen} onClose={() => setRangeOpen(false)} title="Date range">
        {RANGES.map((r) => (
          <Pressable
            key={r.key}
            onPress={() => {
              setRangeKey(r.key);
              setRangeOpen(false);
            }}
            style={[styles.rangeRow, r.key === rangeKey && styles.rangeRowActive]}>
            <AppText variant="title" style={styles.flex}>
              {r.label}
            </AppText>
            {r.key === rangeKey ? <Icon name="checkmark-circle" size={20} color={colors.primary} /> : null}
          </Pressable>
        ))}
        <Button title="Done" variant="white" onPress={() => setRangeOpen(false)} style={styles.done} />
      </BottomSheet>
    </Screen>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryRow}>
      <AppText variant="caption" secondary style={styles.flex}>
        {label}
      </AppText>
      <AppText variant="label">{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  rangePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 18,
    height: 50,
    marginBottom: 14,
  },
  stats: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  card: { marginBottom: 14 },
  cardCaption: { marginBottom: 14 },
  growth: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 },
  summaryTitle: { marginBottom: 8 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  rangeRow: { flexDirection: 'row', alignItems: 'center', padding: 16, borderRadius: 16, marginBottom: 8, backgroundColor: colors.surface },
  rangeRowActive: { borderWidth: 1.5, borderColor: colors.primary },
  done: { marginTop: 8 },
  loader: { marginVertical: 48 },
});

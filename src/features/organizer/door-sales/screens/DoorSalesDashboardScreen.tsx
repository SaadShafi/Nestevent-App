import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { doorSalesHistory, salesSummary, type DoorSaleRow, type SalesSummaryDto } from '@/api/ext/organizerBusiness';
import { AppText, Button, Header, Screen } from '@/components/ui';
import { useEvent } from '@/hooks/useEvent';
import { formatCurrency, formatShortDate, formatTime, pluralize } from '@/lib/format';
import { useTicketsStore } from '@/store';
import { colors, radius } from '@/theme';

import { MissingEvent } from '../../checkout-setup/screens/CustomFeesScreen';

/** Figma "Door Sales Dashboard" — online vs door vs total sold, then Sell Ticket / Previous / Get Started. */
export function DoorSalesDashboardScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const soldTickets = useTicketsStore((s) => s.soldTickets);
  // API mode: GET /events/:id/sales-summary (online / door cash + card / RSVP / complimentary / total).
  const [summary, setSummary] = useState<SalesSummaryDto | null>(null);
  const [summaryError, setSummaryError] = useState<string>();
  // X5: past door sales, newest first; "Load more" fetches the next page.
  const [history, setHistory] = useState<{ rows: DoorSaleRow[]; page: number; hasMore: boolean } | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string>();

  const loadHistory = useCallback(
    async (page: number) => {
      if (!id) return;
      setHistoryLoading(true);
      try {
        const res = await doorSalesHistory(id, page);
        setHistory((h) => ({ rows: page === 1 ? res.rows : [...(h?.rows ?? []), ...res.rows], page, hasMore: res.hasMore }));
        setHistoryError(undefined);
      } catch (e) {
        setHistoryError(errorMessage(e, 'Could not load door sales'));
      } finally {
        setHistoryLoading(false);
      }
    },
    [id],
  );

  // Refresh on focus so a sale made on Sell Ticket shows up when coming back.
  useFocusEffect(
    useCallback(() => {
      if (!API_ENABLED || !id) return;
      salesSummary(id).then(setSummary, (e) => setSummaryError(errorMessage(e, 'Could not load sales')));
      void loadHistory(1);
    }, [id, loadHistory]),
  );

  const stats = useMemo(() => {
    if (summary) return { total: summary.total.tickets, door: summary.door.total.tickets, online: summary.online.tickets };
    const total = event?.ticketTypes.reduce((n, t) => n + t.sold, 0) ?? 0;
    const door = soldTickets.filter((t) => t.eventId === id && t.doorSale).reduce((n, t) => n + t.qty, 0);
    return { total, door, online: Math.max(0, total - door) };
  }, [event, soldTickets, id, summary]);

  if (!event) return <MissingEvent title="Door Sales" />;

  return (
    <Screen scroll>
      <Header title="Door Sales" />
      <AppText variant="label" style={styles.label}>
        Overview
      </AppText>
      <View style={styles.tiles}>
        <Tile icon={<MaterialCommunityIcons name="ticket-outline" size={22} color={colors.primary} />} value={stats.online} label="Online Sold" />
        <Tile icon={<MaterialCommunityIcons name="storefront" size={22} color={colors.primary} />} value={stats.door} label="Door Sales" />
        <Tile icon={<MaterialCommunityIcons name="ticket-confirmation" size={22} color={colors.primary} />} value={stats.total} label="Total Sold" />
      </View>

      {summaryError ? (
        <AppText variant="caption" secondary style={styles.off}>
          {summaryError}
        </AppText>
      ) : null}
      {!event.doorSales?.enabled ? (
        <AppText variant="caption" color={colors.warning} style={styles.off}>
          Door sales are switched off. Turn them on in Door Sales settings to sell tickets.
        </AppText>
      ) : null}

      <View style={styles.actions}>
        <Button title="Sell Ticket" disabled={!event.doorSales?.enabled} onPress={() => router.push(`/organizer/event/${event.id}/sell-ticket`)} />
        {/* Figma labels. "Get Started" continues to Ticket Validity, the next screen in the Figma door-sales row. */}
        <Button title="Previous" variant="white" onPress={() => router.back()} />
        <Button
          title="Get Started"
          variant="surface"
          left={<MaterialCommunityIcons name="chart-areaspline" size={20} color={colors.text} />}
          onPress={() => router.push(`/organizer/event/${event.id}/ticket-validity`)}
        />
      </View>

      {API_ENABLED ? (
        <>
          <AppText variant="label" style={styles.historyLabel}>
            Recent door sales
          </AppText>
          {history?.rows.map((r) => <DoorSaleItem key={r.id} sale={r} />)}
          {history && !history.rows.length ? (
            <AppText variant="caption" secondary>
              No door sales yet.
            </AppText>
          ) : null}
          {historyError ? (
            <AppText variant="caption" secondary>
              {historyError}
            </AppText>
          ) : null}
          {historyLoading && !history ? (
            <AppText variant="caption" secondary>
              Loading door sales…
            </AppText>
          ) : null}
          {history?.hasMore ? (
            <Button title="Load more" variant="surface" loading={historyLoading} onPress={() => loadHistory(history.page + 1)} style={styles.more} />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

function Tile({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) {
  return (
    <View style={styles.tile}>
      {icon}
      <AppText variant="h2" center>
        {value.toLocaleString('en-US')}
      </AppText>
      <AppText variant="caption" secondary center>
        {label}
      </AppText>
    </View>
  );
}

function DoorSaleItem({ sale }: { sale: DoorSaleRow }) {
  const when = `${formatShortDate(sale.createdAt)} · ${formatTime(sale.createdAt)}`;
  return (
    <View style={styles.sale}>
      <View style={styles.saleIcon}>
        <MaterialCommunityIcons name={sale.tender === 'cash' ? 'cash' : 'credit-card-outline'} size={20} color={colors.primary} />
      </View>
      <View style={styles.saleText}>
        <AppText variant="title" numberOfLines={1}>
          {sale.holderName || `Order ${sale.orderNumber}`}
        </AppText>
        <AppText variant="caption" secondary numberOfLines={1}>
          {pluralize(sale.ticketCount, 'ticket')} · {sale.tender === 'cash' ? 'Cash' : 'Card'}
          {sale.operatorName ? ` · by ${sale.operatorName}` : ''}
        </AppText>
      </View>
      <View style={styles.saleRight}>
        <AppText variant="h3">{formatCurrency(sale.amount, { decimals: 2 })}</AppText>
        <AppText variant="caption" secondary>
          {when}
        </AppText>
      </View>
    </View>
  );
}

export default DoorSalesDashboardScreen;

const styles = StyleSheet.create({
  label: { marginTop: 14, marginBottom: 10 },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: 14, paddingHorizontal: 6, alignItems: 'center', gap: 6, minHeight: 113 },
  off: { marginTop: 16 },
  actions: { gap: 16, marginTop: 42 },
  historyLabel: { marginTop: 28, marginBottom: 6 },
  sale: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  saleIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  saleText: { flex: 1, gap: 2 },
  saleRight: { alignItems: 'flex-end', gap: 2 },
  more: { marginTop: 8 },
});

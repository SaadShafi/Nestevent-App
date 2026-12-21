import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { salesSummary, type SalesSummaryDto } from '@/api/ext/organizerBusiness';
import { AppText, Button, Header, Screen } from '@/components/ui';
import { useEvent } from '@/hooks/useEvent';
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
  useEffect(() => {
    if (!API_ENABLED || !id) return;
    salesSummary(id).then(setSummary, (e) => setSummaryError(errorMessage(e, 'Could not load sales')));
  }, [id]);

  const stats = useMemo(() => {
    if (summary) {
      const door = summary.door.tickets ?? (summary.door.cash?.tickets ?? 0) + (summary.door.card?.tickets ?? 0);
      return { total: summary.total.tickets, door, online: summary.online.tickets };
    }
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

export default DoorSalesDashboardScreen;

const styles = StyleSheet.create({
  label: { marginTop: 14, marginBottom: 10 },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: 14, paddingHorizontal: 6, alignItems: 'center', gap: 6, minHeight: 113 },
  off: { marginTop: 16 },
  actions: { gap: 16, marginTop: 42 },
});

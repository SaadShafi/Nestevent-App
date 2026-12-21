import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { issuedTickets } from '@/api/ext/organizerBusiness';
import { CHECK_GREEN } from '@/components/ticketing';
import { AppText, Button, Header, Icon, Screen } from '@/components/ui';
import { useEvent } from '@/hooks/useEvent';
import { formatCurrency, formatTime } from '@/lib/format';
import { useTicketsStore } from '@/store';
import { colors, radius } from '@/theme';

import { MissingEvent } from '../../checkout-setup/screens/CustomFeesScreen';

const shortDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-US', { weekday: 'short' })},${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' })} - ${formatTime(d)}`;
};

/** Figma "Ticket Issued" — success badge, then one ticket card (event, Person / Class / Cost, QR) per sold ticket. */
export function TicketIssuedScreen() {
  const router = useRouter();
  const { id, tickets, sale } = useLocalSearchParams<{ id: string; tickets?: string; sale?: string }>();
  const event = useEvent(id);
  const soldTickets = useTicketsStore((s) => s.soldTickets);
  const issued = useMemo(() => {
    // API mode: the door sale's QR tickets (`?sale=<orderId>`), one card per ticket.
    if (sale) return issuedTickets(sale);
    const ids = new Set((tickets ?? '').split(',').filter(Boolean));
    return soldTickets.filter((t) => ids.has(t.id));
  }, [soldTickets, tickets, sale]);

  if (!event) return <MissingEvent title="Ticket Issued" />;

  return (
    <Screen
      scroll
      footer={
        <View style={styles.footer}>
          <Button title="Sell Another" variant="surface" style={styles.flex} onPress={() => router.replace(`/organizer/event/${event.id}/sell-ticket`)} />
          <Button title="Done" variant="white" style={styles.flex} onPress={() => router.back()} />
        </View>
      }>
      <Header title="Ticket Issued" left="close" />

      <View style={styles.hero}>
        <View style={styles.badge}>
          <Icon name="checkmark-sharp" size={54} color={CHECK_GREEN} />
        </View>
        <AppText variant="h3" center style={styles.heroText}>
          Ticket Sold Successfully!{'\n'}This ticket is now valid for entry.
        </AppText>
      </View>

      {issued.map((t) => (
        <View key={t.id} style={styles.card}>
          <View style={styles.eventRow}>
            <Image source={{ uri: event.cover }} style={styles.thumb} contentFit="cover" />
            <View style={styles.flex}>
              <AppText variant="title" numberOfLines={1}>
                {event.title}
              </AppText>
              <AppText variant="caption" secondary style={styles.line}>
                {shortDate(event.startDate)}
              </AppText>
              <AppText variant="caption" secondary style={styles.line}>
                {event.venueName || event.city}
              </AppText>
            </View>
          </View>
          <View style={styles.tiles}>
            <Tile value={`${t.qty}`} label="Person" />
            <Tile value={t.ticketTypeName} label="Class" />
            <Tile value={formatCurrency(t.cost)} label="Cost" />
          </View>
          <AppText variant="caption" secondary center style={styles.scan}>
            Scan this QR Code · {t.doorSale?.payment === 'card' ? 'Paid by card' : 'Paid in cash'}
          </AppText>
          <View style={styles.qr}>
            <QRCode value={t.qrValue} size={110} color={colors.white} backgroundColor={colors.surface} />
          </View>
        </View>
      ))}
    </Screen>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.tile}>
      <AppText variant="h2" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </AppText>
      <AppText variant="caption" secondary>
        {label}
      </AppText>
    </View>
  );
}

export default TicketIssuedScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  footer: { flexDirection: 'row', gap: 12 },
  hero: { alignItems: 'center', marginTop: 12, marginBottom: 26 },
  badge: { width: 110, height: 110, borderRadius: 55, backgroundColor: 'rgba(109,179,63,0.22)', alignItems: 'center', justifyContent: 'center' },
  heroText: { marginTop: 20, maxWidth: 263, lineHeight: 24 },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: 16, marginBottom: 16 },
  eventRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.bg, borderRadius: radius.lg, padding: 10 },
  thumb: { width: 66, height: 54, borderRadius: radius.sm },
  line: { marginTop: 3 },
  tiles: { flexDirection: 'row', gap: 5, marginTop: 16 },
  tile: { flex: 1, backgroundColor: colors.bg, borderRadius: radius.lg, paddingVertical: 14, paddingHorizontal: 6, alignItems: 'center', gap: 2 },
  scan: { marginTop: 22 },
  qr: { alignItems: 'center', paddingTop: 16 },
});

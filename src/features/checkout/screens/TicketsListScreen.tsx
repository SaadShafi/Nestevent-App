import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { IconBox, StatusPill } from '@/components/ticketing';
import { AppText, Button, EmptyState, Header, Icon, Screen } from '@/components/ui';
import type { TicketType } from '@/data/types';
import { useEvent } from '@/hooks/useEvent';
import { formatCurrency, formatTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { hiddenByGroup, isRuleActive, ruleSummary } from '@/lib/ticketing';
import { colors, radius } from '@/theme';

import { maxSelectable, minSelectable, ticketAvailability } from '../ticketRules';
import { useServerTicketStatesWithStatus } from '../useServerTicketStates';
import { useTypeWaitlist } from '../useTypeWaitlist';

const eventWhen = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-US', { weekday: 'short' })},${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' })} - ${formatTime(d)}`;
};

/**
 * Figma "Tickets" — every ticket type with Popular / Sold Out / Locked states and the unlock rule explained.
 * W3: "Popular" and "Sold out" are the server's computed status (API mode); sold out offers the waitlist (K3).
 */
export function TicketsListScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  // API mode: prices come from the freshly fetched event, not a cached list row (which may lack fee-inclusive prices).
  const { states: serverStates, ready } = useServerTicketStatesWithStatus(id);
  const waitlist = useTypeWaitlist(id);

  const rows = useMemo(() => {
    if (!event) return [];
    const all = event.ticketTypes;
    const hidden = hiddenByGroup(event.ticketGroups);
    const now = Date.now();
    return all
      .filter((t) => !hidden.has(t.id))
      .map((tt) => ({ tt, a: ticketAvailability(tt, all, now, serverStates.get(tt.id), event.waitlistEnabled) }))
      .filter((r) => r.a.visible);
  }, [event, serverStates]);

  if (!event) {
    return (
      <Screen>
        <Header title="Tickets" />
        <EmptyState icon="ticket-outline" title="Event not found" />
      </Screen>
    );
  }

  const nameOf = (ttId: string) => event.ticketTypes.find((t) => t.id === ttId);
  const lockedNotes = rows.filter((r) => r.a.status === 'locked' && isRuleActive(r.tt.options?.link));
  const open = (tt?: TicketType) => {
    haptic.light();
    router.push({ pathname: '/event/[id]/cart', params: tt ? { id: event.id, ticket: tt.id } : { id: event.id } });
  };

  return (
    <Screen scroll>
      <Header title="Tickets" />

      <View style={styles.event}>
        <Image source={{ uri: event.cover }} style={styles.thumb} contentFit="cover" transition={150} />
        <View style={styles.flex}>
          <AppText variant="h3" numberOfLines={1} style={styles.eventTitle}>
            {event.title}
          </AppText>
          <AppText variant="caption" secondary style={styles.eventLine}>
            {eventWhen(event.startDate)}
          </AppText>
          <AppText variant="caption" secondary style={styles.eventLine} numberOfLines={1}>
            {event.venueName || event.city}
            {event.city && event.venueName ? `, ${event.city}` : ''}
          </AppText>
        </View>
      </View>

      <AppText variant="label" style={styles.label}>
        Ticket Types
      </AppText>
      {!ready ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : rows.length === 0 ? <EmptyState icon="ticket-outline" title="No tickets on sale" /> : null}

      {(ready ? rows : []).map(({ tt, a }) => {
        const buyable = a.status === 'available' && maxSelectable(tt) >= minSelectable(tt);
        const pill =
          a.status === 'sold_out' || (a.status === 'available' && !buyable)
            ? 'Sold Out'
            : a.status === 'locked'
              ? 'Locked'
              : a.status === 'ended'
                ? 'Sales ended'
                : a.status === 'not_started'
                  ? 'Soon'
                  : null;
        const sub = a.status === 'locked' ? a.label : tt.description;
        const canWaitlist = !buyable && a.waitlist && (a.status === 'sold_out' || a.status === 'available');
        const onWaitlist = waitlist.waitlisted.includes(tt.id);
        return (
          <Pressable
            key={tt.id}
            onPress={() => open(tt)}
            disabled={!buyable}
            accessibilityRole="button"
            accessibilityLabel={`${tt.name}, ${tt.price > 0 ? formatCurrency(tt.price) : 'Free'}${pill ? `, ${pill}` : ''}`}
            style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
            <View style={styles.cardTop}>
              <IconBox kind={a.status === 'locked' ? 'unlock' : 'ticket'} color={a.status === 'locked' ? colors.text : colors.primary} />
              <View style={styles.flex}>
                <View style={styles.nameRow}>
                  <AppText variant="h3" style={[styles.name, styles.flex]} numberOfLines={1}>
                    {tt.name}
                  </AppText>
                  {serverStates.get(tt.id)?.status === 'popular' ? <StatusPill label="Popular" tone="primary" /> : null}
                </View>
                {sub ? (
                  <AppText variant="caption" secondary style={styles.sub} numberOfLines={2}>
                    {sub}
                  </AppText>
                ) : null}
                <View style={styles.cardBottom}>
                  <AppText variant="h3" style={styles.flex}>
                    {tt.price > 0 ? formatCurrency(tt.price, { decimals: 2 }) : 'Free'}
                  </AppText>
                  {canWaitlist ? (
                    <Button
                      title={onWaitlist ? 'On waitlist' : 'Join waitlist'}
                      size="sm"
                      variant={onWaitlist ? 'surface' : 'outlinePrimary'}
                      fullWidth={false}
                      disabled={onWaitlist}
                      onPress={() => waitlist.join(tt)}
                    />
                  ) : pill ? (
                    <StatusPill label={pill} />
                  ) : (
                    <Icon name="chevron-forward" size={18} color={colors.textMuted} />
                  )}
                </View>
              </View>
            </View>
          </Pressable>
        );
      })}

      {lockedNotes.map(({ tt }) => (
        <View key={tt.id} style={styles.info}>
          <Icon name="information-circle-outline" size={20} color={colors.primary} />
          <AppText style={styles.infoText}>{ruleSummary(tt, tt.options!.link!, nameOf(tt.options!.link!.ticketTypeId))}</AppText>
        </View>
      ))}
    </Screen>
  );
}

export default TicketsListScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  loading: { marginVertical: 32 },
  event: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: radius.md, padding: 6, paddingRight: 12 },
  thumb: { width: 68, height: 62, borderRadius: radius.sm },
  eventTitle: { fontSize: 16 },
  eventLine: { marginTop: 4, fontSize: 11 },
  label: { marginTop: 20, marginBottom: 10 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 12, marginBottom: 16 },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { fontSize: 18, marginTop: 2 },
  sub: { marginTop: 8, fontSize: 13 },
  cardBottom: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  info: { flexDirection: 'row', gap: 10, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, alignItems: 'flex-start' },
  infoText: { flex: 1, fontSize: 16, lineHeight: 22 },
});

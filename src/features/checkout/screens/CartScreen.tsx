import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, BottomSheet, Button, Card, EmptyState, Header, Icon, Input, Screen, Stepper, useToast } from '@/components/ui';
import type { TicketType } from '@/data/types';
import { useEvent } from '@/hooks/useEvent';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { guestServiceFee, orderTotals, useCartStore } from '@/store';
import { colors, layout, radius } from '@/theme';

import { OrderSummaryRows } from '../components/OrderSummary';
import { maxSelectable, minSelectable, ticketAvailability, type TicketAvailability } from '../ticketRules';

const ticketMeta = (t: TicketType) => {
  const fee = guestServiceFee(t);
  const parts = [t.price > 0 ? formatCurrency(t.price) + (fee ? ` + ${formatCurrency(fee, { decimals: 2 })} fee` : '') : 'Free'];
  if (t.isGuestList && t.saleEnds) parts.push(`Sale ends ${t.saleEnds}`);
  else {
    if (t.minPerOrder > 1) parts.push(`Min ${t.minPerOrder}`);
    parts.push(`Max ${t.maxPerOrder}`);
    if (t.ageRestriction && t.ageRestriction !== 'None') parts.push(t.ageRestriction);
  }
  return parts.join(' · ');
};

/**
 * Modal routes get their own SafeAreaProvider: inside an iOS sheet the native top inset is 0 (the sheet
 * already sits below the status bar) while full-screen (Android / deep link) it is the real notch inset.
 */
export function CartScreen() {
  return (
    <SafeAreaProvider>
      <CartBody />
    </SafeAreaProvider>
  );
}

type Row = { tt: TicketType; avail: TicketAvailability; purchasable: boolean };

function CartBody() {
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const lines = useCartStore((s) => s.lines);
  const setEvent = useCartStore((s) => s.setEvent);
  const setQty = useCartStore((s) => s.setQty);

  const [unlocked, setUnlocked] = useState<string[]>([]);
  const [waitlisted, setWaitlisted] = useState<string[]>([]);
  const [passwordFor, setPasswordFor] = useState<TicketType | null>(null);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | undefined>();

  useEffect(() => {
    if (id) setEvent(id);
  }, [id, setEvent]);

  const rows = useMemo<Row[]>(() => {
    const all = event?.ticketTypes ?? [];
    const now = Date.now();
    return all
      .map((tt) => {
        const avail = ticketAvailability(tt, all, now);
        const purchasable = avail.status === 'available' && maxSelectable(tt) >= minSelectable(tt);
        return { tt, avail, purchasable };
      })
      .filter((r) => r.avail.visible);
  }, [event]);

  // Drop cart lines for tickets that are no longer on sale (sold out, hidden, sales window closed…).
  useEffect(() => {
    if (!event) return;
    lines.forEach((l) => {
      const row = rows.find((r) => r.tt.id === l.ticketTypeId);
      if (!row || !row.purchasable) setQty(l.ticketTypeId, 0);
      else if (l.qty > maxSelectable(row.tt)) setQty(l.ticketTypeId, maxSelectable(row.tt));
    });
  }, [event, rows, lines, setQty]);

  const totals = useMemo(() => orderTotals(event, lines), [event, lines]);
  const qtyOf = (ttId: string) => lines.find((l) => l.ticketTypeId === ttId)?.qty ?? 0;

  if (!event) {
    return (
      <Screen>
        <Header title="Cart" left="close" />
        <EmptyState icon="cart-outline" title="Event not found" />
      </Screen>
    );
  }

  /** Stepper respects min / max per order: 0 jumps straight to the minimum, and below the minimum clears. */
  const change = (tt: TicketType, next: number) => {
    const cur = qtyOf(tt.id);
    const min = minSelectable(tt);
    let v = next;
    if (next > cur && cur < min) v = min;
    else if (next < cur && next < min) v = 0;
    setQty(tt.id, Math.min(v, maxSelectable(tt)));
  };

  const joinWaitlist = (tt: TicketType) => {
    haptic.success();
    setWaitlisted((w) => [...w, tt.id]);
    toast(`You're on the waitlist for ${tt.name}. We'll let you know if spots open up.`, 'success');
  };

  const submitPassword = () => {
    if (!passwordFor) return;
    if (password.trim() !== (passwordFor.options?.password ?? '')) {
      haptic.error();
      setPasswordError('Incorrect password');
      return;
    }
    haptic.success();
    setUnlocked((u) => [...u, passwordFor.id]);
    toast(`${passwordFor.name} unlocked`, 'success');
    setPasswordFor(null);
  };

  const renderRight = ({ tt, avail, purchasable }: Row) => {
    if (avail.status === 'sold_out' || (avail.status === 'available' && !purchasable)) {
      if (avail.waitlist) {
        const joined = waitlisted.includes(tt.id);
        return (
          <Button
            title={joined ? 'On waitlist' : 'Join waitlist'}
            size="sm"
            variant={joined ? 'surface' : 'outlinePrimary'}
            fullWidth={false}
            disabled={joined}
            onPress={() => joinWaitlist(tt)}
          />
        );
      }
      return <StatusPill label="Sold out" />;
    }
    if (avail.status !== 'available') return null;
    // A quantity already in the (persisted) cart means it was unlocked on an earlier visit.
    if (tt.options?.password && !unlocked.includes(tt.id) && qtyOf(tt.id) === 0) {
      return (
        <Button
          title="Unlock"
          size="sm"
          variant="outlinePrimary"
          fullWidth={false}
          left={<Icon name="lock-closed" size={14} color={colors.primary} />}
          onPress={() => {
            setPassword('');
            setPasswordError(undefined);
            setPasswordFor(tt);
          }}
        />
      );
    }
    return <Stepper value={qtyOf(tt.id)} min={0} max={maxSelectable(tt)} onChange={(v) => change(tt, v)} />;
  };

  return (
    <Screen padded={false} edges={['top']}>
      <View style={styles.headerWrap}>
        <Header title="Cart" left="close" />
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.list}>
        {rows.length === 0 ? (
          <EmptyState icon="ticket-outline" title="No tickets available" message="Tickets for this event aren't on sale right now." />
        ) : null}
        {rows.map((row) => {
          const { tt, avail } = row;
          const qty = qtyOf(tt.id);
          const dim = avail.status !== 'available';
          return (
            <Card key={tt.id} selected={qty > 0} style={styles.ticket} padding={18}>
              <View style={styles.top}>
                <View style={[styles.flex, dim && styles.dim]}>
                  <View style={styles.nameRow}>
                    {tt.options?.password ? <Icon name="lock-closed" size={14} color={colors.textSecondary} /> : null}
                    <AppText variant="h2" style={styles.flexShrink}>
                      {tt.name}
                    </AppText>
                  </View>
                  <AppText variant="caption" secondary style={styles.meta}>
                    {ticketMeta(tt)}
                  </AppText>
                </View>
                {renderRight(row)}
              </View>
              {tt.description ? (
                <AppText variant="caption" muted style={styles.desc} numberOfLines={3}>
                  {tt.description}
                </AppText>
              ) : null}
              {avail.label && avail.status !== 'sold_out' ? (
                <View style={styles.notice}>
                  <Icon name={avail.status === 'locked' ? 'lock-closed-outline' : 'time-outline'} size={14} color={colors.warning} />
                  <AppText variant="captionMedium" color={colors.warning} style={styles.flexShrink}>
                    {avail.label}
                  </AppText>
                </View>
              ) : null}
              {tt.options?.requireApproval ? (
                <View style={styles.notice}>
                  <Icon name="shield-checkmark-outline" size={14} color={colors.info} />
                  <AppText variant="captionMedium" color={colors.info}>
                    Requires approval
                  </AppText>
                </View>
              ) : null}
              {tt.checkoutNote ? (
                <AppText variant="caption" secondary style={styles.desc}>
                  {tt.checkoutNote}
                </AppText>
              ) : null}
            </Card>
          );
        })}
      </ScrollView>

      <View style={[styles.summary, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <AppText variant="h2" style={styles.summaryTitle}>
          Order Summary
        </AppText>
        <OrderSummaryRows totals={totals} />
        <Button
          title="Add To Cart"
          disabled={totals.quantity === 0}
          style={styles.cta}
          onPress={() => {
            haptic.medium();
            router.push(`/event/${event.id}/checkout`);
          }}
        />
      </View>

      <BottomSheet visible={!!passwordFor} onClose={() => setPasswordFor(null)} title="Password protected">
        <AppText secondary style={styles.sheetCopy}>
          Enter the password from the organizer to unlock {passwordFor?.name ?? 'this ticket'}.
        </AppText>
        <Input
          placeholder="Password"
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            if (passwordError) setPasswordError(undefined);
          }}
          password
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          onSubmitEditing={submitPassword}
          error={passwordError}
          autoFocus
        />
        <Button title="Unlock ticket" variant="white" onPress={submitPassword} />
      </BottomSheet>
    </Screen>
  );
}

function StatusPill({ label }: { label: string }) {
  return (
    <View style={styles.pill}>
      <AppText variant="captionMedium" secondary>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  dim: { opacity: 0.6 },
  headerWrap: { paddingHorizontal: layout.screenPadding, paddingTop: 8 },
  list: { paddingHorizontal: layout.screenPadding, paddingBottom: 24 },
  ticket: { marginBottom: 14 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meta: { marginTop: 4 },
  desc: { marginTop: 10 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  pill: { backgroundColor: colors.surfaceHigh, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 7 },
  sheetCopy: { marginBottom: 16 },
  summary: {
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    paddingHorizontal: layout.screenPadding,
    paddingTop: 22,
  },
  summaryTitle: { marginBottom: 12 },
  cta: { marginTop: 20 },
});

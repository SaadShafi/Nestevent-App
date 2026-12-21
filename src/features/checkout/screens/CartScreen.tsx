import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { API_ENABLED, errorMessage } from '@/api';
import { waitlistRemote } from '@/api/ext/guest';
import { SelectableSection, StatusPill, type PickRow } from '@/components/ticketing';
import { AppText, BottomSheet, Button, EmptyState, Header, Icon, Input, Screen, Stepper, useToast } from '@/components/ui';
import type { TicketType } from '@/data/types';
import { useEvent } from '@/hooks/useEvent';
import { haptic } from '@/lib/haptics';
import { sectionMeta, ticketSections, type TicketSection } from '@/lib/ticketing';
import { orderTotals, useCartStore } from '@/store';
import { colors, layout, radius } from '@/theme';

import { CheckoutSteps } from '../components/CheckoutSteps';
import { OrderSummaryRows } from '../components/OrderSummary';
import { maxSelectable, minSelectable, ticketAvailability, type TicketAvailability } from '../ticketRules';
import { quoteTotals, useServerQuote } from '../useServerQuote';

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

const clamp = (n: number, tt: TicketType) => Math.max(minSelectable(tt), Math.min(n, maxSelectable(tt)));

/** Figma "Cart" (step 1): ticket groups with checks + one quantity per group, Order Summary, Add To Cart. */
function CartBody() {
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { id, ticket } = useLocalSearchParams<{ id: string; ticket?: string }>();
  const event = useEvent(id);
  const lines = useCartStore((s) => s.lines);
  const setEvent = useCartStore((s) => s.setEvent);
  const setQty = useCartStore((s) => s.setQty);

  const [unlocked, setUnlocked] = useState<string[]>([]);
  const [waitlisted, setWaitlisted] = useState<string[]>([]);
  const [passwordFor, setPasswordFor] = useState<TicketType | null>(null);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [sectionQty, setSectionQty] = useState<Record<string, number>>({});
  const [openKey, setOpenKey] = useState<string | null>(null);

  useEffect(() => {
    if (id) setEvent(id);
  }, [id, setEvent]);

  // API mode: show "On waitlist" for the ticket type I'm already waiting for.
  useEffect(() => {
    if (!API_ENABLED || !id) return;
    waitlistRemote
      .mine(id)
      .then((e) => e?.ticketTypeId && setWaitlisted((w) => (w.includes(e.ticketTypeId!) ? w : [...w, e.ticketTypeId!])))
      .catch(() => undefined);
  }, [id]);

  const avail = useMemo(() => {
    const all = event?.ticketTypes ?? [];
    const now = Date.now();
    return new Map<string, TicketAvailability & { purchasable: boolean }>(
      all.map((tt) => {
        const a = ticketAvailability(tt, all, now);
        return [tt.id, { ...a, purchasable: a.status === 'available' && maxSelectable(tt) >= minSelectable(tt) }];
      }),
    );
  }, [event]);

  const sections = useMemo<TicketSection[]>(() => {
    if (!event) return [];
    const visible = event.ticketTypes.filter((t) => avail.get(t.id)?.visible);
    return ticketSections(visible, event.ticketGroups, { guestView: true }).filter((s) => s.tickets.length);
  }, [event, avail]);

  const qtyOf = (ttId: string) => lines.find((l) => l.ticketTypeId === ttId)?.qty ?? 0;
  const purchasable = (tt: TicketType) => !!avail.get(tt.id)?.purchasable && !(tt.options?.password && !unlocked.includes(tt.id) && qtyOf(tt.id) === 0);

  // Drop cart lines for tickets that are no longer on sale (sold out, hidden, sales window closed…).
  useEffect(() => {
    if (!event) return;
    const shown = new Set(sections.flatMap((s) => s.tickets.map((t) => t.id)));
    lines.forEach((l) => {
      const tt = event.ticketTypes.find((t) => t.id === l.ticketTypeId);
      if (!tt || !shown.has(tt.id) || !avail.get(tt.id)?.purchasable) setQty(l.ticketTypeId, 0);
      else if (l.qty > maxSelectable(tt)) setQty(l.ticketTypeId, maxSelectable(tt));
    });
  }, [event, sections, avail, lines, setQty]);

  // Coming from the Tickets list: pre-select the tapped ticket and open its card once.
  const preselected = useRef(false);
  useEffect(() => {
    if (preselected.current || !event || !sections.length) return;
    preselected.current = true;
    const target = ticket ? event.ticketTypes.find((t) => t.id === ticket) : undefined;
    const withLines = sections.find((s) => s.tickets.some((t) => qtyOf(t.id) > 0));
    const home = target ? sections.find((s) => s.tickets.some((t) => t.id === target.id)) : undefined;
    setOpenKey((home ?? withLines ?? sections[0])!.key);
    if (target && avail.get(target.id)?.purchasable && !target.options?.password && lines.length === 0) setQty(target.id, minSelectable(target));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event, sections]);

  // API mode: the summary comes from POST /orders/quote; local fee math is mock-only (C3).
  const server = useServerQuote(API_ENABLED ? event?.id : undefined, lines, null, { debounceMs: 300 });
  const totals = useMemo(() => {
    if (!API_ENABLED) return orderTotals(event, lines);
    if (server.quote && !server.loading) return quoteTotals(server.quote);
    const quantity = lines.reduce((n, l) => n + l.qty, 0);
    const subtotal = lines.reduce((n, l) => n + l.qty * (event?.ticketTypes.find((t) => t.id === l.ticketTypeId)?.price ?? 0), 0);
    return { quantity, subtotal, discountAmt: 0, serviceFee: 0, customFees: [], tax: 0, total: subtotal };
  }, [event, lines, server.quote, server.loading]);

  if (!event) {
    return (
      <Screen>
        <Header title="Cart" left="close" />
        <EmptyState icon="cart-outline" title="Event not found" />
      </Screen>
    );
  }

  const selectedIn = (s: TicketSection) => s.tickets.filter((t) => qtyOf(t.id) > 0);
  const qtyFor = (s: TicketSection) => sectionQty[s.key] ?? (selectedIn(s)[0] ? qtyOf(selectedIn(s)[0]!.id) : 1);

  const toggleTicket = (s: TicketSection, ttId: string) => {
    const tt = s.tickets.find((t) => t.id === ttId)!;
    haptic.selection();
    if (qtyOf(ttId) > 0) setQty(ttId, 0);
    else setQty(ttId, clamp(qtyFor(s), tt));
  };

  const changeQty = (s: TicketSection, n: number) => {
    setSectionQty((m) => ({ ...m, [s.key]: n }));
    const selected = selectedIn(s);
    if (selected.length) selected.forEach((t) => setQty(t.id, clamp(n, t)));
    else {
      // A one-ticket card has nothing to tick — the stepper picks it.
      const only = s.tickets.filter(purchasable);
      if (only.length === 1) setQty(only[0]!.id, clamp(n, only[0]!));
    }
  };

  const joinWaitlist = async (tt: TicketType) => {
    if (API_ENABLED) {
      try {
        // GST-06: FIFO waitlist for this ticket type; an offer holds a place for 48 h.
        await waitlistRemote.join(event.id, tt.id);
      } catch (e) {
        haptic.error();
        toast(errorMessage(e, 'Could not join the waitlist'), 'error');
        return;
      }
    }
    haptic.success();
    setWaitlisted((w) => [...w, tt.id]);
    toast(`You're on the waitlist for ${tt.name}. We'll let you know if spots open up.`, 'success');
  };

  const openUnlock = (tt: TicketType) => {
    setPassword('');
    setPasswordError(undefined);
    setPasswordFor(tt);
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

  const rowFor = (tt: TicketType): PickRow => {
    const a = avail.get(tt.id)!;
    const note = (text: string, tone: string) => (
      <AppText variant="caption" color={tone} numberOfLines={2} style={styles.note}>
        {text}
      </AppText>
    );
    if (a.status === 'sold_out' || (a.status === 'available' && !a.purchasable)) {
      if (a.waitlist) {
        const joined = waitlisted.includes(tt.id);
        return {
          tt,
          selectable: false,
          status: <Button title={joined ? 'On waitlist' : 'Join waitlist'} size="sm" variant={joined ? 'surface' : 'outlinePrimary'} fullWidth={false} disabled={joined} onPress={() => joinWaitlist(tt)} />,
        };
      }
      return { tt, selectable: false, status: <StatusPill label="Sold Out" /> };
    }
    if (a.status === 'locked') return { tt, selectable: false, status: <StatusPill label="Locked" />, note: a.label ? note(a.label, colors.warning) : undefined };
    if (a.status !== 'available') return { tt, selectable: false, status: <StatusPill label={a.status === 'ended' ? 'Sales ended' : 'Soon'} />, note: a.label ? note(a.label, colors.warning) : undefined };
    if (tt.options?.password && !unlocked.includes(tt.id) && qtyOf(tt.id) === 0) {
      return {
        tt,
        selectable: false,
        onBlockedPress: () => openUnlock(tt),
        status: (
          <Button
            title="Unlock"
            size="sm"
            variant="outlinePrimary"
            fullWidth={false}
            left={<Icon name="lock-closed" size={14} color={colors.primary} />}
            onPress={() => openUnlock(tt)}
          />
        ),
      };
    }
    return { tt, selectable: true, note: tt.options?.requireApproval ? note('Requires approval', colors.info) : undefined };
  };

  const next = () => {
    haptic.medium();
    const hasQuestions = (event.checkout?.questions ?? []).length > 0;
    router.push(hasQuestions ? `/event/${event.id}/additional-info` : `/event/${event.id}/checkout`);
  };

  return (
    <Screen padded={false} edges={['top']}>
      <View style={styles.headerWrap}>
        <Header title="Cart" left="close" />
        <CheckoutSteps current={1} />
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.list}>
        {sections.length === 0 ? (
          <EmptyState icon="ticket-outline" title="No tickets available" message="Tickets for this event aren't on sale right now." />
        ) : null}
        {sections.map((s) => {
          const selected = selectedIn(s);
          const maxQty = selected.length ? Math.min(...selected.map(maxSelectable)) : Math.max(1, ...s.tickets.filter(purchasable).map(maxSelectable), 1);
          const minQty = selected.length ? Math.max(...selected.map(minSelectable)) : 1;
          return (
            <SelectableSection
              key={s.key}
              icon={s.group ? 'crown' : 'ticket'}
              title={s.title}
              meta={sectionMeta(s.tickets)}
              rows={s.tickets.map(rowFor)}
              selectedIds={selected.map((t) => t.id)}
              qty={Math.min(qtyFor(s), maxQty)}
              maxQty={maxQty}
              minQty={minQty}
              onToggleTicket={(ttId) => toggleTicket(s, ttId)}
              onQty={(n) => changeQty(s, n)}
              open={openKey === s.key}
              onToggleOpen={(o) => setOpenKey(o ? s.key : null)}
              stepper={(p) => <Stepper {...p} />}
            />
          );
        })}
      </ScrollView>

      <View style={[styles.summary, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <AppText variant="h2" style={styles.summaryTitle}>
          Order Summary
        </AppText>
        <OrderSummaryRows totals={totals} />
        {API_ENABLED && server.error ? (
          <AppText variant="caption" color={colors.danger} style={styles.quoteError} onPress={server.retry}>
            {server.error} · Tap to retry
          </AppText>
        ) : null}
        <Button title="Add To Cart" disabled={totals.quantity === 0} style={styles.cta} onPress={next} />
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

const styles = StyleSheet.create({
  headerWrap: { paddingHorizontal: layout.screenPadding, paddingTop: 8 },
  list: { paddingHorizontal: layout.screenPadding, paddingBottom: 24 },
  note: { textAlign: 'right' },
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
  quoteError: { marginTop: 8 },
});

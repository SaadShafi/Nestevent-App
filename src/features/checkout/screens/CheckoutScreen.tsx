import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { API_ENABLED, CLIENT_VALIDATION, errorMessage, eventAccessFor, hydrateMyTickets, isApiError, mediaApi, newIdempotencyKey, ordersApi, toDollars, trackingRefFor, type OrderAnswerInput } from '@/api';
import { publishableKey as configPublishableKey } from '@/api/ext/organizerBusiness';
import { EventRow } from '@/components/EventCard';
import { AppText, BottomSheet, Button, Card, EmptyState, Header, Icon, IconButton, Screen, useToast } from '@/components/ui';
import { tabPath } from '@/features/home/utils';
import { useEvent } from '@/hooks/useEvent';
import { formatCurrency, maskCard } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { collectPayment, PaymentError, resolvePublishableKey } from '@/lib/payments';
import type { Attachment } from '@/data/types';
import { BANK_TRANSFER_OPTION, CARD_PAYMENT_METHODS, DEFAULT_PAYMENT_METHOD_ID, PAYMENT_METHODS, orderTotals, round2, useAuthStore, useCartStore, useTicketsStore, type CheckoutAnswers } from '@/store';
import { colors, fonts, layout, radius } from '@/theme';

import { AddressCard } from '../components/AddressCard';
import { CheckoutSteps } from '../components/CheckoutSteps';
import { validateAnswers } from '../components/CheckoutQuestionsForm';
import { PaymentBrand } from '../components/PaymentBrand';
import { useServerQuote } from '../useServerQuote';

const money = (n: number) => formatCurrency(n, { decimals: 2 });

/** C1: API mode lists card methods only (Apple Pay / Google Pay run inside the Stripe sheet). */
const ALL_METHODS = API_ENABLED ? CARD_PAYMENT_METHODS : PAYMENT_METHODS;
const METHODS = ALL_METHODS.filter((m) => {
  if (m.brand === 'applepay') return Platform.OS === 'ios';
  if (m.brand === 'googlepay') return Platform.OS === 'android';
  return true;
});

/** Modal route: own SafeAreaProvider so the header clears the status bar when presented full-screen (see CartScreen). */
export function CheckoutScreen() {
  return (
    <SafeAreaProvider>
      <CheckoutBody />
    </SafeAreaProvider>
  );
}

function CheckoutBody() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const user = useAuthStore((s) => s.user);

  const lines = useCartStore((s) => s.lines);
  const promoCode = useCartStore((s) => s.promoCode);
  const promoDiscount = useCartStore((s) => s.promoDiscount);
  const addresses = useCartStore((s) => s.addresses);
  const selectedAddressId = useCartStore((s) => s.selectedAddressId);
  const paymentMethodId = useCartStore((s) => s.paymentMethodId);
  const applyPromo = useCartStore((s) => s.applyPromo);
  const setPaymentMethod = useCartStore((s) => s.setPaymentMethod);
  const clearCart = useCartStore((s) => s.clear);
  const answers = useCartStore((s) => s.answers);
  const termsAcceptedFor = useCartStore((s) => s.termsAcceptedFor);
  const purchase = useTicketsStore((s) => s.purchase);

  const [promo, setPromo] = useState(promoCode ?? '');
  const [promoError, setPromoError] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [feesInfo, setFeesInfo] = useState(false);
  /** Server price (API mode): fees, promo and total always come from /orders/quote, never from local math. */
  const server = useServerQuote(API_ENABLED ? event?.id : undefined, lines, promoCode);
  const { quote, setQuote } = server;
  /** One key per Place Order attempt so a retry after a network error can't double-charge. */
  const orderKey = useRef<string | null>(null);
  /** Set when Place Order sent the guest to the Terms screen; the order completes once they accept. */
  const pendingTerms = useRef(false);
  /** False once this screen unmounted: a late payment result must not navigate from a screen that is gone. */
  const mounted = useRef(true);
  /** Set once the order succeeded: no second Place Order while we leave. */
  const done = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Card is the primary method: an unknown / stale persisted choice falls back to it (card is first in the list).
  useEffect(() => {
    if (!METHODS.some((m) => m.id === paymentMethodId)) setPaymentMethod(DEFAULT_PAYMENT_METHOD_ID);
  }, [paymentMethodId, setPaymentMethod]);

  // While the order is being placed / paid, Android back must not close Checkout under the payment sheet.
  useEffect(() => {
    if (!placing) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [placing]);

  const address = addresses.find((a) => a.id === selectedAddressId) ?? addresses.find((a) => a.isDefault) ?? addresses[0];
  const method = METHODS.find((m) => m.id === paymentMethodId) ?? METHODS[0]!;

  const totals = useMemo(() => orderTotals(event, lines, promoDiscount), [event, lines, promoDiscount]);
  const questions = event?.checkout?.questions ?? [];
  const terms = event?.checkout?.termsOfService?.trim() ?? '';
  // API mode: `quote` is only ever the quote for the CURRENT lines + promo (see useServerQuote) — never stale.
  const perPerson = API_ENABLED
    ? quote && quote.quantity > 0
      ? toDollars(quote.total) / quote.quantity
      : 0
    : totals.quantity > 0
      ? totals.total / totals.quantity
      : 0;
  const agreed = !!event && termsAcceptedFor === event.id;

  // Back from Terms of Service: finish the order the guest started, if they accepted. Wait for the Terms modal
  // to finish dismissing first — presenting the payment sheet during that animation fails / freezes on iOS.
  const placeRef = useRef<(accepted: boolean) => void>(() => {});
  useFocusEffect(
    useCallback(() => {
      if (!pendingTerms.current) return;
      pendingTerms.current = false;
      if (!agreed) return;
      const t = setTimeout(() => placeRef.current(true), 450);
      return () => clearTimeout(t);
    }, [agreed]),
  );

  if (!event) {
    return (
      <Screen>
        <Header title="Checkout" left="close" />
        <EmptyState icon="cart-outline" title="Event not found" />
      </Screen>
    );
  }

  const onApplyPromo = () => {
    if (!promo.trim()) {
      setPromoError('Enter a promo code');
      haptic.error();
      return;
    }
    if (API_ENABLED) return void applyPromoRemote(promo.trim().toUpperCase());
    const ok = applyPromo(promo);
    if (ok) {
      setPromoError(null);
      haptic.success();
      toast(`Promo ${promo.trim().toUpperCase()} applied`, 'success');
    } else {
      setPromoError('Invalid promo code');
      haptic.error();
    }
  };

  const applyPromoRemote = async (code: string) => {
    try {
      const q = await ordersApi.quote(
        { eventId: event.id, lines: lines.map(({ ticketTypeId, qty }) => ({ ticketTypeId, qty })), promoCode: code },
        eventAccessFor(event.id),
      );
      if (!q.promoCode && !q.discount) {
        // Quote succeeded but ignored the code (not valid for these tickets).
        setPromoError("This promo code doesn't apply to your tickets");
        haptic.error();
        return;
      }
      setQuote(q, code);
      useCartStore.setState({ promoCode: code, promoDiscount: 0 });
      setPromoError(null);
      haptic.success();
      toast(`Promo ${code} applied`, 'success');
    } catch (e) {
      setPromoError(errorMessage(e, 'Invalid promo code'));
      haptic.error();
    }
  };

  /**
   * Order finished: Checkout is replaced by the success screen. Not when this screen is already gone (e.g. closed
   * while the webhook was being awaited) — a late replace from an unmounted screen is what opened unexpected screens.
   */
  const finish = () => {
    done.current = true;
    clearCart();
    haptic.success();
    if (mounted.current) router.replace(`/event/${event.id}/checkout-success`);
  };

  const onRemove = () => {
    if (placing) return;
    haptic.light();
    clearCart();
    if (router.canGoBack()) router.back();
    else router.replace(`/event/${event.id}`);
  };

  const onPlaceOrder = (accepted = agreed) => {
    if (totals.quantity === 0 || placing || done.current) return;
    if (CLIENT_VALIDATION && Object.keys(validateAnswers(questions, answers)).length) {
      haptic.error();
      toast('Answer the required questions first', 'error');
      router.push({ pathname: '/event/[id]/additional-info', params: { id: event.id, from: 'checkout' } });
      return;
    }
    if (terms && !accepted) {
      pendingTerms.current = true;
      router.push(`/event/${event.id}/terms`);
      return;
    }
    if (API_ENABLED) return void placeOrderRemote();
    setPlacing(true);
    haptic.medium();
    purchase({
      eventId: event.id,
      lines: lines.map((l) => {
        const tt = event.ticketTypes.find((t) => t.id === l.ticketTypeId);
        return { ticketTypeId: l.ticketTypeId, ticketTypeName: tt?.name ?? 'Ticket', qty: l.qty, price: tt?.price ?? 0 };
      }),
      holderName: user.displayName,
      holderAvatar: user.avatar,
      total: totals.total,
      tax: totals.tax,
      subtotal: round2(totals.subtotal - totals.discountAmt),
      fees: round2(totals.serviceFee + totals.customFees.reduce((n, f) => n + f.amount, 0)),
      answers,
      termsAccepted: terms ? true : undefined,
    });
    finish();
  };

  const placeOrderRemote = async () => {
    setPlacing(true);
    haptic.medium();
    orderKey.current ??= newIdempotencyKey();
    try {
      const apiAnswers = await buildApiAnswers(answers);
      const r = await ordersApi.create(
        {
          eventId: event.id,
          lines: lines.map(({ ticketTypeId, qty }) => ({ ticketTypeId, qty })),
          promoCode: promoCode ?? undefined,
          answers: apiAnswers.length ? apiAnswers : undefined,
          acceptedTermsVersion: terms ? (quote?.termsVersion ?? undefined) : undefined,
          contact: { email: user.email || undefined },
          trackingRef: trackingRefFor(event.id),
        },
        orderKey.current,
        eventAccessFor(event.id),
      );
      if (r.requiresPayment) {
        // Key from the order (same Stripe account as the intent), else GET /payments/config, else the env fallback.
        const key = await resolvePublishableKey(r.publishableKey, configPublishableKey);
        if (!r.clientSecret || !key) {
          await ordersApi.cancel(r.order.id).catch(() => undefined);
          orderKey.current = null;
          toast('Card payments are not available right now. Please try again later.', 'error');
          return;
        }
        let outcome: 'paid' | 'cancelled';
        try {
          outcome = await collectPayment({
            clientSecret: r.clientSecret,
            publishableKey: key,
            email: user.email || undefined,
            name: user.displayName,
            customer: r.customer,
            ephemeralKey: r.ephemeralKey,
          });
        } catch (e) {
          // Release the reserved tickets so the next attempt starts clean.
          await ordersApi.cancel(r.order.id).catch(() => undefined);
          orderKey.current = null;
          throw e;
        }
        if (outcome === 'cancelled') {
          await ordersApi.cancel(r.order.id).catch(() => undefined);
          orderKey.current = null;
          return;
        }
      }
      // The Stripe webhook decides the final state: paid, or expired/cancelled/refunded (late payment, event cancelled).
      const final = r.order.status === 'paid' ? r.order : await ordersApi.waitUntilPaid(r.order.id, { isCancelled: () => !mounted.current });
      orderKey.current = null;
      if (final.status === 'pending') {
        // Charged but the webhook has not landed yet: tickets appear in Tickets as soon as it does.
        done.current = true;
        clearCart();
        await hydrateMyTickets().catch(() => undefined);
        if (!mounted.current) return;
        toast('Payment received. Your tickets will appear in Tickets in a moment.', 'info');
        // One action that pops the checkout modals back to the tabs and opens Tickets for the CURRENT role. The old
        // `replace('/(guest)/(tabs)/tickets')` stacked a second tab navigator over the modals (and sent organizers
        // to the guest tabs).
        router.dismissTo(tabPath('tickets') as never);
        return;
      }
      if (final.status !== 'paid') {
        haptic.error();
        toast(
          final.status === 'refunded' || final.status === 'partially_refunded'
            ? 'Your payment could not be completed and was refunded.'
            : 'Your order could not be completed. Any charge will be refunded.',
          'error',
        );
        return;
      }
      await hydrateMyTickets().catch(() => undefined);
      finish();
    } catch (e) {
      haptic.error();
      // A business error means the order was rejected — the next tap is a new attempt.
      if (isApiError(e) && e.status < 500 && e.status !== 0) orderKey.current = null;
      // Checkout questions are validated by the server: name the missing ones and send the buyer back to them.
      if (isApiError(e) && ['ANSWERS_REQUIRED', 'INVALID_ANSWER', 'ANSWER_TOO_LONG'].includes(e.code)) {
        const missing = (e.details as { questions?: string[] } | undefined)?.questions;
        toast(missing?.length ? `${e.message}: ${missing.join(', ')}` : e.message, 'error');
        if (mounted.current) router.push({ pathname: '/event/[id]/additional-info', params: { id: event.id, from: 'checkout' } });
        return;
      }
      toast(e instanceof PaymentError ? e.message : errorMessage(e, 'Could not place your order'), 'error');
    } finally {
      if (mounted.current) setPlacing(false);
    }
  };

  placeRef.current = onPlaceOrder;

  // C3: API mode renders the quote's fee lines exactly as returned; the local math below is mock-only.
  const feeLines = quote
    ? quote.feeLines.map((f) => ({ key: f.key, label: f.label, amount: toDollars(f.amount) }))
    : API_ENABLED
      ? []
      : [
        ...totals.customFees.map((f) => ({ key: f.id, label: f.name, amount: f.amount })),
        ...(totals.serviceFee ? [{ key: 'platform', label: 'Platform Fee', amount: totals.serviceFee }] : []),
        ...(totals.tax ? [{ key: 'processing', label: 'Processing Fee', amount: totals.tax }] : []),
      ];
  const shown = quote
    ? { subtotal: toDollars(quote.subtotal), discount: toDollars(quote.discount), total: toDollars(quote.total) }
    : { subtotal: totals.subtotal, discount: totals.discountAmt, total: totals.total };
  const priced = !API_ENABLED || !!quote;
  /** API mode: the quote's face-value unit price; `null` (placeholder) until it's in — never the all-in list price. */
  const unitPrice = (ttId: string, fallback: number): number | null => {
    if (!API_ENABLED) return fallback;
    const ql = quote?.lines.find((l) => l.ticketTypeId === ttId);
    return ql ? toDollars(ql.unitPrice) : null;
  };

  return (
    <Screen padded={false} edges={['top']} keyboard>
      <View style={styles.headerWrap}>
        {/* No swipe-to-dismiss / close while paying: the payment result must come back to a mounted Checkout. */}
        <Stack.Screen options={{ gestureEnabled: !placing }} />
        <Header
          title="Checkout"
          left="close"
          onBack={() => {
            if (placing || done.current) return;
            if (router.canGoBack()) router.back();
            else router.replace(`/event/${event.id}`);
          }}
        />
        <CheckoutSteps current={3} />
      </View>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 130 + insets.bottom }}>
        <View style={styles.padded}>
          {/* C2: tickets are digital — no delivery address step in API mode. */}
          {API_ENABLED ? null : (
          <>
          <AppText variant="label" style={styles.label}>
            Delivery Address
          </AppText>
          <Pressable
            onPress={() => {
              haptic.light();
              router.push('/delivery-address');
            }}
            style={({ pressed }) => [styles.addRow, pressed && styles.pressed]}>
            <AppText variant="body" secondary style={styles.flex}>
              Add Delivery Address
            </AppText>
            <View style={styles.plus}>
              <Icon name="add" size={18} color={colors.white} />
            </View>
          </Pressable>
          {address ? <AddressCard address={address} onEdit={() => router.push(`/delivery-address?id=${address.id}`)} /> : null}
          </>
          )}

          <AppText variant="label" style={styles.label}>
            Order Details
          </AppText>
          <EventRow
            event={{ ...event, priceFrom: API_ENABLED ? (quote ? toDollars(quote.subtotal) : event.priceFrom) : totals.subtotal }}
            right={<IconButton name="trash-outline" size={36} iconSize={18} color={colors.danger} backgroundColor="transparent" onPress={onRemove} accessibilityLabel="Remove from cart" />}
          />

        </View>

        <View style={styles.summary}>
          <AppText variant="h2" style={styles.summaryTitle}>
            Your Order
          </AppText>
          {lines.map((l) => {
            const tt = event.ticketTypes.find((t) => t.id === l.ticketTypeId);
            if (!tt) return null;
            const price = unitPrice(tt.id, tt.price);
            return (
              <View key={l.ticketTypeId} style={styles.orderLine}>
                <View style={styles.flex}>
                  <AppText variant="bodyMedium">{tt.name}</AppText>
                  <AppText variant="body" secondary style={styles.qty}>
                    Qty: {l.qty}
                  </AppText>
                </View>
                {price == null ? <ActivityIndicator size="small" color={colors.primary} /> : <AppText variant="bodyMedium">{money(price)}</AppText>}
              </View>
            );
          })}
          <View style={styles.rule} />
          {!priced ? (
            server.error ? (
              <Pressable onPress={server.retry} style={styles.quoteState} accessibilityRole="button">
                <AppText variant="caption" color={colors.danger}>
                  {server.error} · Tap to retry
                </AppText>
              </Pressable>
            ) : (
              <View style={styles.quoteState}>
                <ActivityIndicator color={colors.primary} />
                <AppText variant="caption" secondary>
                  Calculating fees…
                </AppText>
              </View>
            )
          ) : (
            // Only real (server-quoted in API mode) amounts are rendered — no provisional local numbers.
            <>
              <BreakdownRow label="Subtotal" value={money(shown.subtotal)} />
              {promoCode && shown.discount ? <BreakdownRow label={`Promo ${promoCode}`} value={`-${money(shown.discount)}`} color={colors.success} /> : null}
              {feeLines.length ? (
                <>
                  <Pressable onPress={() => setFeesInfo(true)} style={styles.feesHead} hitSlop={6} accessibilityRole="button" accessibilityLabel="What are these fees?">
                    <AppText variant="h2">Fees</AppText>
                    <Icon name="information-circle-outline" size={20} color={colors.text} />
                  </Pressable>
                  {feeLines.map((f) => (
                    <Fragment key={f.key}>
                      <BreakdownRow label={f.label} value={money(f.amount)} />
                    </Fragment>
                  ))}
                </>
              ) : null}
              <View style={styles.rule} />
              <View style={styles.totalRow}>
                <AppText variant="h3" style={styles.flex}>
                  Total
                </AppText>
                <AppText variant="h1">{money(shown.total)}</AppText>
              </View>
            </>
          )}

          <View style={[styles.promo, promoError ? styles.promoError : null]}>
            <TextInput
              value={promo}
              onChangeText={(t) => {
                setPromo(t);
                if (promoError) setPromoError(null);
              }}
              placeholder="Apply Promo Code"
              placeholderTextColor={colors.placeholder}
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={onApplyPromo}
              style={styles.promoInput}
            />
            <Button title="Apply" size="sm" fullWidth={false} onPress={onApplyPromo} style={styles.promoBtn} />
          </View>
          {promoError ? (
            <AppText variant="caption" color={colors.danger} style={styles.promoErrorText}>
              {promoError}
            </AppText>
          ) : null}

          <AppText variant="title" style={styles.paymentLabel}>
            Payment Method
          </AppText>
          <Card onPress={() => !placing && setSheet(true)} style={styles.payment} padding={14}>
            <View style={styles.brand}>
              <PaymentBrand brand={method.brand} />
            </View>
            <View style={styles.flex}>
              <AppText variant="title">{method.label}</AppText>
              <AppText variant="caption" secondary>
                {method.last4 ? maskCard(method.last4) : method.fee ?? ''}
              </AppText>
            </View>
            <Icon name="chevron-down" size={18} color={colors.text} />
          </Card>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.flex}>
          <AppText variant="caption" secondary>
            Price
          </AppText>
          <View style={styles.priceRow}>
            {priced ? (
              <AppText variant="h1">{formatCurrency(perPerson, { decimals: 2 }).replace('$', '$ ')}</AppText>
            ) : (
              <ActivityIndicator color={colors.primary} style={styles.priceLoading} />
            )}
            <AppText variant="caption" secondary>
              /Person
            </AppText>
          </View>
        </View>
        <Button
          title="Place Order"
          fullWidth={false}
          disabled={totals.quantity === 0 || !priced}
          loading={placing}
          onPress={() => onPlaceOrder()}
          style={styles.cta}
        />
      </View>

      <BottomSheet visible={feesInfo} onClose={() => setFeesInfo(false)} title="About these fees">
        <AppText secondary style={styles.sheetCopy}>
          Organizer fees are set by the event host. The platform fee covers ticketing on Nest, and the processing fee covers secure
          card payments.
        </AppText>
        <Button title="Got it" variant="white" onPress={() => setFeesInfo(false)} />
      </BottomSheet>

      <BottomSheet visible={sheet} onClose={() => setSheet(false)} title="Select Card" scroll>
        {METHODS.map((m) => {
          const active = m.id === paymentMethodId;
          return (
            <Pressable
              key={m.id}
              onPress={() => {
                haptic.selection();
                setPaymentMethod(m.id);
                setSheet(false);
              }}
              style={[styles.methodRow, active && styles.methodActive]}>
              <View style={styles.brand}>
                <PaymentBrand brand={m.brand} size={26} />
              </View>
              <View style={styles.flex}>
                <AppText variant="title">{m.label}</AppText>
                <AppText variant="caption" secondary>
                  {m.last4 ? maskCard(m.last4) : m.fee ?? ''}
                </AppText>
              </View>
              {active ? <Icon name="checkmark-circle" size={20} color={colors.primary} /> : null}
            </Pressable>
          );
        })}
        {/* Secondary option: bank transfer via the planned third-party payment service — not live yet, so not selectable. */}
        <View style={[styles.methodRow, styles.methodDisabled]} accessibilityState={{ disabled: true }} accessibilityHint={BANK_TRANSFER_OPTION.note}>
          <View style={styles.brand}>
            <Icon name="business-outline" size={22} color={colors.textSecondary} />
          </View>
          <View style={styles.flex}>
            <AppText variant="title" color={colors.textSecondary}>
              {BANK_TRANSFER_OPTION.label} · Coming soon
            </AppText>
            <AppText variant="caption" muted>
              {BANK_TRANSFER_OPTION.note}
            </AppText>
          </View>
        </View>
      </BottomSheet>
    </Screen>
  );
}

/**
 * Checkout answers → API answers. G9: file answers are uploaded first (purpose `checkout_upload`) and sent as
 * `fileKey`; text / select answers pass through.
 */
async function buildApiAnswers(answers: CheckoutAnswers | undefined): Promise<OrderAnswerInput[]> {
  const out: OrderAnswerInput[] = [];
  for (const [questionId, v] of Object.entries(answers ?? {})) {
    if (Array.isArray(v)) out.push({ questionId, values: v.map(String) });
    else if (typeof v === 'string' && v) out.push({ questionId, text: v });
    else if (v && typeof v === 'object' && 'uri' in v) {
      const file = v as Attachment;
      let size = file.size ?? 0;
      if (!size) size = (await (await fetch(file.uri)).blob()).size;
      const up = await mediaApi.uploadCheckoutFile({ uri: file.uri, mimeType: file.mimeType || 'application/octet-stream', size, name: file.name });
      out.push({ questionId, fileKey: up.key });
    }
  }
  return out;
}

function BreakdownRow({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.breakRow}>
      <AppText variant="bodyMedium" color={color} style={styles.flex} numberOfLines={1}>
        {label}
      </AppText>
      <AppText variant="bodyMedium" color={color}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.8 },
  headerWrap: { paddingHorizontal: layout.screenPadding, paddingTop: 8 },
  padded: { paddingHorizontal: layout.screenPadding },
  label: { marginBottom: 10, marginTop: 4 },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingLeft: 18,
    paddingRight: 8,
    height: 54,
    marginBottom: 16,
  },
  plus: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  summary: {
    marginTop: 24,
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    paddingHorizontal: layout.screenPadding,
    paddingTop: 22,
    paddingBottom: 24,
  },
  summaryTitle: { marginBottom: 16 },
  orderLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
  qty: { marginTop: 6 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: '#3A3A3A', marginVertical: 16 },
  breakRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  quoteState: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 },
  feesHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, marginBottom: 16, alignSelf: 'flex-start' },
  totalRow: { flexDirection: 'row', alignItems: 'center' },
  sheetCopy: { marginBottom: 20 },
  promo: {
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderRadius: radius.pill,
    paddingLeft: 18,
    paddingRight: 6,
    height: 54,
    gap: 8,
  },
  promoError: { borderWidth: 1, borderColor: colors.danger },
  promoErrorText: { marginTop: 6, marginLeft: 6 },
  promoInput: { flex: 1, color: colors.text, fontFamily: fonts.regular, fontSize: 14, height: '100%' },
  promoBtn: { height: 42, paddingHorizontal: 22, alignSelf: 'center' },
  paymentLabel: { marginTop: 20, marginBottom: 10 },
  payment: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.bg },
  brand: { width: 40, alignItems: 'center', justifyContent: 'center' },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: layout.screenPadding,
    paddingTop: 12,
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  cta: { paddingHorizontal: 32 },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    marginBottom: 8,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  methodActive: { borderColor: colors.primary },
  methodDisabled: { opacity: 0.6 },
  priceLoading: { marginVertical: 6, marginRight: 4 },
});

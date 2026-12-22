import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage, mapOrder } from '@/api';
import { getOrderRemote, loadRefundReasons, refundReasonLabel, refundReasons, requestRefundRemote, type RefundReason, type RefundReasonCode } from '@/api/ext/guest';
import { EventSummaryCard } from '@/components/EventSummaryCard';
import { CHECK_GREEN, CheckCircle } from '@/components/ticketing';
import { AppText, Button, EmptyState, Header, Icon, Input, Screen, useToast } from '@/components/ui';
import type { Order } from '@/data/types';
import { useEvent } from '@/hooks/useEvent';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useTicketsStore } from '@/store';
import { colors, radius } from '@/theme';

import { OTHER_REASON, REFUND_REASONS, REFUND_STATUS, myOrderIdForEvent, refundOrderCode, refundState } from '../refund';

const MAX_DETAILS = 500;

/**
 * Reasons shown on Request Refund. API mode uses the server's codes (RefundRequestDto.reason) — the route
 * param carries the code and screens show its label (T3: `labels.refundReasons`, hard-coded list until the
 * contract loads); mock mode keeps the Figma wording.
 */
const toOptions = (list: RefundReason[]) => list.map((r) => ({ value: r.code as string, label: r.label }));
const OTHER_VALUE = API_ENABLED ? 'other' : OTHER_REASON;
const reasonLabel = (v: string | undefined) => (API_ENABLED ? (refundReasonLabel(v) ?? '—') : (v ?? '—'));

/** The reason options; re-renders once the contract labels arrive so `reasonLabel` shows them too. */
function useRefundReasons() {
  const [reasons, setReasons] = useState(() => (API_ENABLED ? toOptions(refundReasons()) : REFUND_REASONS.map((r) => ({ value: r, label: r }))));
  useEffect(() => {
    if (API_ENABLED) void loadRefundReasons().then((list) => setReasons(toOptions(list)));
  }, []);
  return reasons;
}

/** Pull the latest order state (refund decided?) into the store. */
function useFreshOrder(orderId: string | undefined) {
  useEffect(() => {
    if (!API_ENABLED || !orderId) return;
    getOrderRemote(orderId)
      .then((dto) => {
        const prev = useTicketsStore.getState().orders.find((o) => o.id === orderId);
        const mapped = mapOrder(dto, prev?.ticketIds);
        // RefundRequestDto stores the free text as `note`; the shared mapper reads `details`.
        const updated = { ...mapped, refundDetails: mapped.refundDetails ?? (dto.refund?.note as string | undefined) };
        useTicketsStore.setState((st) => ({ orders: st.orders.some((o) => o.id === orderId) ? st.orders.map((o) => (o.id === orderId ? updated : o)) : [updated, ...st.orders] }));
      })
      .catch(() => undefined);
  }, [orderId]);
}

/* ─── Shared bits ──────────────────────────────────────────────────────────── */

function DetailsCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <AppText variant="title" style={styles.cardTitle}>
        {title}
      </AppText>
      {children}
    </View>
  );
}

/** Stacked label + value (Reason / Additional Details). */
function StackRow({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.stackRow, !last && styles.divider]}>
      <AppText variant="bodyMedium">{label}</AppText>
      <AppText variant="caption" secondary style={styles.stackValue}>
        {value}
      </AppText>
    </View>
  );
}

/** Label left, value right (Order ID / Ticket / Amount / Status). */
function ValueRow({ label, children, last }: { label: string; children: ReactNode; last?: boolean }) {
  return (
    <View style={[styles.valueRow, !last && styles.divider]}>
      <AppText variant="bodyMedium" style={styles.flex}>
        {label}
      </AppText>
      {children}
    </View>
  );
}

function InfoNote({ children }: { children: string }) {
  return (
    <View style={styles.note}>
      <Icon name="information-circle" size={20} color={colors.textMuted} />
      <AppText style={styles.noteText}>{children}</AppText>
    </View>
  );
}

function StatusPill({ order }: { order: Order }) {
  const state = refundState(order) ?? 'under_review';
  const s = REFUND_STATUS[state];
  return (
    <View style={[styles.pill, { backgroundColor: s.bg }]}>
      <AppText variant="captionMedium" color={s.fg}>
        {s.label}
      </AppText>
    </View>
  );
}

function RequestDetails({ order }: { order: Order }) {
  return (
    <DetailsCard title="Request Details">
      <ValueRow label="Order ID">
        <AppText variant="caption" secondary>
          {refundOrderCode(order.id)}
        </AppText>
      </ValueRow>
      <ValueRow label="Ticket">
        <AppText variant="caption" secondary numberOfLines={1} style={styles.valueText}>
          {order.lines.map((l) => l.ticketTypeName).join(', ')}
        </AppText>
      </ValueRow>
      <ValueRow label="Amount">
        <AppText variant="caption" secondary>
          {formatCurrency(order.total, { decimals: 2 })}
        </AppText>
      </ValueRow>
      <ValueRow label="Status" last>
        <StatusPill order={order} />
      </ValueRow>
    </DetailsCard>
  );
}

function useMyOrder(eventId: string | undefined, orderIdParam?: string) {
  const myTickets = useTicketsStore((s) => s.myTickets);
  const orders = useTicketsStore((s) => s.orders);
  const orderId = orderIdParam ?? (eventId ? myOrderIdForEvent(myTickets, eventId) : undefined);
  return { orderId, order: orders.find((o) => o.id === orderId) };
}

function NotFound({ title }: { title: string }) {
  return (
    <Screen>
      <Header title={title} />
      <EmptyState icon="receipt-outline" title="Order not found" message="We couldn't find a ticket order for this event." />
    </Screen>
  );
}

/* ─── G7 Request Refund ────────────────────────────────────────────────────── */

/** Figma "Request Refund": pick a reason, add optional details, Continue to review. */
export function RequestRefundScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const { orderId } = useMyOrder(id);
  const reasons = useRefundReasons();
  const [reason, setReason] = useState<string>(reasons[0]!.value);
  const [details, setDetails] = useState('');

  if (!event || !orderId) return <NotFound title="Request Refund" />;

  const next = () => {
    if (reason === OTHER_VALUE && !details.trim()) {
      haptic.error();
      toast('Tell us more about your request', 'error');
      return;
    }
    haptic.light();
    router.push({ pathname: '/event/[id]/refund-review', params: { id: event.id, reason, details: details.trim() } });
  };

  return (
    <Screen scroll keyboard footer={<Button title="Continue" variant="white" onPress={next} />}>
      <Header title="Request Refund" />
      <EventSummaryCard event={event} />

      <AppText variant="h3" style={styles.question}>
        Why are you requesting a refund?
      </AppText>
      {reasons.map(({ value: r, label }) => {
        const on = reason === r;
        return (
          <Pressable
            key={r}
            onPress={() => {
              haptic.selection();
              setReason(r);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={styles.reason}>
            {on ? <CheckCircle checked size={22} /> : <View style={styles.emptyRadio} />}
            <AppText variant="title" style={styles.flex}>
              {label}
            </AppText>
          </Pressable>
        );
      })}

      <Input
        label={reason === OTHER_VALUE ? 'Add Details' : 'Add Details (Optional)'}
        placeholder="Tell Us More About Your Request..."
        value={details}
        onChangeText={setDetails}
        multiline
        maxLength={MAX_DETAILS}
        showCounter
        containerStyle={styles.details}
      />
    </Screen>
  );
}

/* ─── G8 Review Request ────────────────────────────────────────────────────── */

/** Figma "Review Request": confirm reason + details, then Submit Refund Request. */
export function ReviewRefundScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id, reason, details } = useLocalSearchParams<{ id: string; reason?: string; details?: string }>();
  const event = useEvent(id);
  const { orderId } = useMyOrder(id);
  const requestRefund = useTicketsStore((s) => s.requestRefund);
  const reasons = useRefundReasons();
  const [sending, setSending] = useState(false);

  if (!event || !orderId) return <NotFound title="Review Request" />;

  const submit = async () => {
    if (sending) return;
    setSending(true);
    if (API_ENABLED) {
      try {
        const dto = await requestRefundRemote(orderId, (reason || 'cannot_attend') as RefundReasonCode, details || undefined);
        const prev = useTicketsStore.getState().orders.find((o) => o.id === orderId);
        const mapped = mapOrder(dto, prev?.ticketIds);
        const updated = { ...mapped, refundDetails: mapped.refundDetails ?? (details || undefined) };
        useTicketsStore.setState((st) => ({ orders: st.orders.map((o) => (o.id === orderId ? updated : o)) }));
        haptic.success();
        router.replace({ pathname: '/event/[id]/refund-sent', params: { id: event.id, order: orderId } });
      } catch (e) {
        haptic.error();
        toast(errorMessage(e, 'Could not submit the refund request'), 'error');
      } finally {
        setSending(false);
      }
      return;
    }
    const order = requestRefund(orderId, reason || REFUND_REASONS[0], details);
    if (!order) {
      setSending(false);
      haptic.error();
      toast('Could not submit the refund request', 'error');
      return;
    }
    haptic.success();
    router.replace({ pathname: '/event/[id]/refund-sent', params: { id: event.id, order: order.id } });
  };

  return (
    <Screen
      scroll
      footer={
        <View style={styles.footerStack}>
          <InfoNote>Your Request Will Be Reviewed By The Organizer. You'll Receive A Notification Once A Decision Is Made.</InfoNote>
          <Button title="Submit Refund Request" variant="white" loading={sending} onPress={submit} />
        </View>
      }>
      <Header title="Review Request" />
      <EventSummaryCard event={event} />
      <View style={styles.gap} />
      <DetailsCard title="Refund Request Details">
        <StackRow label="Reason" value={reason ? reasonLabel(reason) : reasons[0]!.label} last={!details} />
        {details ? <StackRow label="Additional Details" value={details} last /> : null}
      </DetailsCard>
    </Screen>
  );
}

/* ─── G9 Refund Request Sent ───────────────────────────────────────────────── */

/** Figma "Refund Request Sent!" — "Back to my Tickets" returns to Ticket Order, as in the prototype. */
export function RefundSentScreen() {
  const router = useRouter();
  const { id, order: orderParam } = useLocalSearchParams<{ id: string; order?: string }>();
  const { order } = useMyOrder(id, orderParam);
  useFreshOrder(order?.id);

  if (!order) return <NotFound title="Review Request" />;

  return (
    <Screen
      scroll
      footer={
        <Button
          title="Back to my Tickets"
          variant="white"
          onPress={() => {
            // Pop the refund screens off the stack, then open Ticket Order over the event (prototype target).
            router.dismissTo({ pathname: '/event/[id]', params: { id } });
            setTimeout(() => router.push({ pathname: '/event/[id]/ticket-order', params: { id } }), 50);
          }}
        />
      }>
      {/* Figma keeps the "Review Request" header on this success state. */}
      <Header title="Review Request" />
      <View style={styles.hero}>
        <View style={styles.ring}>
          <View style={styles.badge}>
            <Icon name="checkmark-sharp" size={44} color={colors.white} />
          </View>
        </View>
        <AppText variant="h1" center style={styles.heroTitle}>
          Refund Request Sent!
        </AppText>
        <AppText secondary center style={styles.heroText}>
          Your refund request has been{'\n'}submitted successfully
        </AppText>
      </View>
      <RequestDetails order={order} />
      <View style={styles.gap} />
      <InfoNote>{REFUND_STATUS[refundState(order) ?? 'under_review'].note}</InfoNote>
    </Screen>
  );
}

/* ─── G10 Request Status ───────────────────────────────────────────────────── */

/** Figma "Request Status" (Under Review); Approved / Declined reuse the layout with their own pill + note. */
export function RefundStatusScreen() {
  const { id, order: orderParam } = useLocalSearchParams<{ id: string; order?: string }>();
  const event = useEvent(id);
  const { orderId, order } = useMyOrder(id, orderParam);
  useFreshOrder(orderId);
  useRefundReasons();

  if (!event || !order || !refundState(order)) return <NotFound title="Request Status" />;

  return (
    <Screen scroll>
      <Header title="Request Status" />
      <EventSummaryCard event={event} />
      <View style={styles.gap} />
      <DetailsCard title="Refund Request Details">
        <StackRow label="Reason" value={reasonLabel(order.refundReason)} last={!order.refundDetails} />
        {order.refundDetails ? <StackRow label="Additional Details" value={order.refundDetails} last /> : null}
      </DetailsCard>
      <View style={styles.gap} />
      <RequestDetails order={order} />
      <View style={styles.gap} />
      <InfoNote>{REFUND_STATUS[refundState(order)!].note}</InfoNote>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { height: 16 },
  footerStack: { gap: 16 },
  question: { marginTop: 20, marginBottom: 8, fontSize: 17 },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  emptyRadio: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.surfaceHigh },
  details: { marginTop: 18 },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, paddingHorizontal: 14, paddingTop: 16, paddingBottom: 4 },
  cardTitle: { marginBottom: 6 },
  stackRow: { paddingVertical: 10 },
  stackValue: { marginTop: 6 },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, minHeight: 50 },
  valueText: { maxWidth: '60%' },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#3A3A3A' },
  note: { flexDirection: 'row', gap: 10, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, alignItems: 'flex-start' },
  noteText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  pill: { borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 },
  hero: { alignItems: 'center', marginTop: 8, marginBottom: 22 },
  ring: { width: 98, height: 98, borderRadius: 49, borderWidth: 1, borderColor: CHECK_GREEN, alignItems: 'center', justifyContent: 'center' },
  badge: { width: 84, height: 84, borderRadius: 42, backgroundColor: CHECK_GREEN, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { marginTop: 18 },
  heroText: { marginTop: 8, lineHeight: 21 },
});

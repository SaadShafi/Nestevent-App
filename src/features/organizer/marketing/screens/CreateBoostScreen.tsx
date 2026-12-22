import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage, isApiError, newIdempotencyKey, CLIENT_VALIDATION } from '@/api';
import { boostPackages, cancelBoostRemote, createBoostRemote, publishableKey } from '@/api/ext/organizerBusiness';
import { AppText, Button, DateTimeField, Header, Icon, Input, Screen, Select, useToast } from '@/components/ui';
import { collectPayment } from '@/lib/payments';
import { useMyEvents } from '@/features/organizer/hooks';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { TAX_RATE, useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { parseMoney } from '../../utils';
import { PLATFORM_PAYMENT_METHODS, PaymentBrandIcon, PaymentMethodSheet } from '../components/PaymentMethodSheet';

const DURATIONS = ['1 Day', '3 Days', '7 Days', '14 Days', '30 Days'].map((d) => ({ value: d, label: d }));
const STARTS = [
  { value: 'Immediately', label: 'Immediately' },
  { value: 'Schedule', label: 'Schedule', description: 'Starts on the event publish date' },
];

const FUNDING = [
  { value: 'wallet' as const, label: 'Marketing wallet', description: 'Uses your marketing balance' },
  { value: 'card' as const, label: 'Card', description: 'One card payment' },
];
const BOOST_ERROR: Record<string, string> = {
  BOOST_EXISTS: 'This event already has a boost pending or running.',
  INSUFFICIENT_MARKETING_BALANCE: 'Your marketing balance is too low. Top up your wallet or pay by card.',
  EVENT_NOT_BOOSTABLE: 'This event can’t be boosted (it must be published and upcoming).',
};

export function CreateBoostScreen() {
  return API_ENABLED ? <RemoteCreateBoost /> : <LocalCreateBoost />;
}

/**
 * API mode (O9): fixed packages from GET /boosts/packages (no free budget), funded by the marketing wallet or a
 * card. Every boost waits for admin review ("Pending review") before it runs.
 */
function RemoteCreateBoost() {
  const router = useRouter();
  const toast = useToast();
  const events = useMyEvents();
  const eventOptions = useMemo(() => events.map((e) => ({ value: e.id, label: e.title })), [events]);
  const [packages, setPackages] = useState<{ days: number; price: number }[] | null>(null);
  const [loadError, setLoadError] = useState<string>();
  const [eventId, setEventId] = useState<string | null>(null);
  const [days, setDays] = useState<string | null>(null);
  const [start, setStart] = useState('Immediately');
  const [startAt, setStartAt] = useState<Date | null>(null);
  const [funding, setFunding] = useState<'wallet' | 'card'>('wallet');
  const [errors, setErrors] = useState<{ event?: string; days?: string; start?: string }>({});
  const [paying, setPaying] = useState(false);
  // One key per purchase attempt: a retry after a network error reuses it, a successful purchase resets it.
  const idemKey = useRef(newIdempotencyKey());

  useEffect(() => {
    boostPackages().then(
      (p) => {
        setPackages(p);
        setDays((d) => d ?? String(p.find((x) => x.days === 3)?.days ?? p[0]?.days ?? ''));
      },
      (e) => setLoadError(errorMessage(e, 'Could not load boost packages')),
    );
  }, []);

  const durationOptions = (packages ?? []).map((p) => ({
    value: String(p.days),
    label: `${p.days} ${p.days === 1 ? 'Day' : 'Days'} · ${formatCurrency(p.price, { decimals: 2 })}`,
  }));
  const pkg = packages?.find((p) => String(p.days) === days);

  const submit = async () => {
    const next: typeof errors = {};
    // The boost is booked for an event and a package (duration); the server validates the rest (start, fit, funds).
    if (!eventId) next.event = 'Select an event to boost';
    if (!pkg) next.days = 'Choose a boost package';
    if (CLIENT_VALIDATION && start === 'Schedule' && !startAt) next.start = 'Pick a start date';
    setErrors(next);
    if (Object.keys(next).length || !eventId || !pkg) {
      haptic.error();
      return;
    }
    setPaying(true);
    try {
      const boost = await createBoostRemote(
        {
          eventId,
          durationDays: pkg.days,
          funding,
          startMode: start === 'Schedule' ? 'scheduled' : 'immediately',
          startAt: start === 'Schedule' && startAt ? startAt.toISOString() : undefined,
        },
        idemKey.current,
      );
      idemKey.current = newIdempotencyKey();
      if (funding === 'card') {
        const key = await publishableKey();
        if (!boost.clientSecret || !key) throw new Error('Card payments are not available right now. Pay from your marketing wallet instead.');
        const outcome = await collectPayment({ clientSecret: boost.clientSecret, publishableKey: key, label: 'Event boost' });
        if (outcome === 'cancelled') {
          // Free the event again (otherwise 409 BOOST_EXISTS on the next try).
          await cancelBoostRemote(boost.id).catch(() => undefined);
          toast('Payment cancelled — the boost was not booked', 'info');
          return;
        }
      }
      haptic.success();
      toast('Boost booked — pending review. It starts once Nest approves it.', 'success');
      router.back();
    } catch (e) {
      haptic.error();
      toast(isApiError(e) ? (BOOST_ERROR[e.code] ?? errorMessage(e)) : errorMessage(e, 'Could not book the boost'), 'error');
    } finally {
      setPaying(false);
    }
  };

  return (
    <Screen scroll keyboard footer={<Button title="Boost payment" variant="white" loading={paying} onPress={() => void submit()} />}>
      <Header title="Create Boost Event" />
      <Select
        label="Select Event"
        placeholder="Select event"
        options={eventOptions}
        value={eventId}
        onChange={(v) => {
          setEventId(v);
          setErrors((e) => ({ ...e, event: undefined }));
        }}
        error={errors.event}
      />
      <Select
        label="Boost Package"
        placeholder={packages ? 'Choose duration' : 'Loading packages…'}
        options={durationOptions}
        value={days}
        onChange={(v) => {
          setDays(v);
          setErrors((e) => ({ ...e, days: undefined }));
        }}
        error={errors.days ?? loadError}
      />
      <Select label="Start" options={[STARTS[0]!, { value: 'Schedule', label: 'Schedule', description: 'Starts on the date you pick (after approval)' }]} value={start} onChange={setStart} />
      {start === 'Schedule' ? (
        <DateTimeField
          label="Start date"
          value={startAt}
          onChange={(d) => {
            setStartAt(d);
            setErrors((e) => ({ ...e, start: undefined }));
          }}
          minimumDate={new Date()}
          error={errors.start}
        />
      ) : null}
      <Select label="Pay with" options={FUNDING} value={funding} onChange={setFunding} />

      <View style={styles.summary}>
        <AppText variant="h2" style={styles.summaryTitle}>
          Order Summary
        </AppText>
        <Row label="Duration" value={pkg ? `${pkg.days} ${pkg.days === 1 ? 'day' : 'days'}` : '—'} />
        <Row label="Package price" value={pkg ? formatCurrency(pkg.price, { decimals: 2 }) : '—'} />
        <View style={[styles.row, styles.totalRow]}>
          <AppText variant="h2">Total Payment</AppText>
          <AppText variant="h1">{pkg ? formatCurrency(pkg.price) : '—'}</AppText>
        </View>
        <AppText variant="caption" secondary>
          Every boost is reviewed by Nest before it goes live. Cancel before it starts for a full refund.
        </AppText>
      </View>
    </Screen>
  );
}

/** Create Boost Event: event, duration, budget, start + order summary and payment. */
function LocalCreateBoost() {
  const router = useRouter();
  const toast = useToast();
  const events = useMyEvents();
  const addBoost = useOrganizerStore((s) => s.addBoost);
  const eventOptions = useMemo(() => events.map((e) => ({ value: e.id, label: e.title })), [events]);

  const [eventId, setEventId] = useState<string | null>(null);
  const [duration, setDuration] = useState('3 Days');
  const [budget, setBudget] = useState('150');
  const [start, setStart] = useState('Immediately');
  const [paymentId, setPaymentId] = useState(PLATFORM_PAYMENT_METHODS[0]?.id ?? 'pm_card');
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [errors, setErrors] = useState<{ event?: string; budget?: string }>({});
  const clearError = (key: keyof typeof errors) => setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));

  const amount = parseMoney(budget);
  const days = parseInt(duration, 10) || 1;
  const tax = +(amount * TAX_RATE).toFixed(2);
  const total = +(amount + tax).toFixed(2);
  const payment = PLATFORM_PAYMENT_METHODS.find((m) => m.id === paymentId) ?? PLATFORM_PAYMENT_METHODS[0];

  const submit = () => {
    const next: typeof errors = {};
    if (!eventId) next.event = 'Select an event to boost';
    if (!/^\$?\d+(\.\d{1,2})?$/.test(budget.trim())) next.budget = 'Enter a numeric budget';
    else if (amount <= 0) next.budget = 'Budget must be greater than 0';
    setErrors(next);
    if (Object.keys(next).length || !eventId) {
      haptic.error();
      return;
    }
    addBoost({ eventId, duration, budget: amount, start });
    haptic.success();
    toast(`Boost payment of ${formatCurrency(total, { decimals: 2 })} confirmed`, 'success');
    router.back();
  };

  return (
    <Screen scroll keyboard footer={<Button title="Boost payment" variant="white" onPress={submit} />}>
      <Header title="Create Boost Event" />
      <Select
        label="Select Event"
        placeholder="Select event"
        options={eventOptions}
        value={eventId}
        onChange={(v) => {
          setEventId(v);
          clearError('event');
        }}
        error={errors.event}
      />
      <Select label="Boost Duration" options={DURATIONS} value={duration} onChange={setDuration} />
      <Input
        label="Budget"
        placeholder="$150"
        value={budget}
        onChangeText={(t) => {
          setBudget(t);
          clearError('budget');
        }}
        keyboardType="decimal-pad"
        left={<AppText secondary>$</AppText>}
        error={errors.budget}
      />
      <Select label="Start" options={STARTS} value={start} onChange={setStart} />

      <View style={styles.summary}>
        <AppText variant="h2" style={styles.summaryTitle}>
          Order Summary
        </AppText>
        <Row label="Quantity" value={`${days}`} />
        <Row label="Tax fee" value={formatCurrency(tax, { decimals: 2 })} />
        <Row label="Ticket Price" value={formatCurrency(amount)} />
        <View style={[styles.row, styles.totalRow]}>
          <AppText variant="h2">Total Payment</AppText>
          <AppText variant="h1">{formatCurrency(total)}</AppText>
        </View>

        <AppText variant="h3" style={styles.paymentTitle}>
          Payment Method
        </AppText>
        <Pressable onPress={() => setPaymentOpen(true)} style={({ pressed }) => [styles.payment, pressed && styles.pressed]}>
          <View style={styles.payIcon}>{payment ? <PaymentBrandIcon brand={payment.brand} size={18} /> : null}</View>
          <View style={styles.flex}>
            <AppText variant="title">{payment?.label ?? 'Payment method'}</AppText>
            {payment?.last4 ? (
              <AppText variant="caption" secondary>
                **** **** **** {payment.last4}
              </AppText>
            ) : payment?.fee ? (
              <AppText variant="caption" secondary>
                {payment.fee}
              </AppText>
            ) : null}
          </View>
          <Icon name="chevron-down" size={18} color={colors.text} />
        </Pressable>
      </View>

      <PaymentMethodSheet visible={paymentOpen} onClose={() => setPaymentOpen(false)} value={paymentId} onChange={setPaymentId} />
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <AppText variant="caption" secondary>
        {label}
      </AppText>
      <AppText variant="caption">{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  summary: { backgroundColor: colors.bgElevated, borderRadius: radius.xxl, padding: 18, marginTop: 4, gap: 10 },
  summaryTitle: { marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  totalRow: { marginTop: 4 },
  paymentTitle: { marginTop: 10 },
  payment: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    minHeight: 60,
  },
  payIcon: { width: 36, alignItems: 'center' },
});

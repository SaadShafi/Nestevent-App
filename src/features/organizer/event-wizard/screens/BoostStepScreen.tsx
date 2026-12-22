import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, CLIENT_VALIDATION } from '@/api/config';
import { errorMessage, isApiError } from '@/api/errors';
import { eventStatus, isRemote, publishErrorMessage, saveDraftRemote } from '@/api/ext/organizerEvents';
import { toDollars } from '@/api/mappers';
import { cancelBoostRemote, createBoostRemote, publishableKey } from '@/api/ext/organizerBusiness';
import { marketingApi } from '@/api/services/organizations';
import { collectPayment } from '@/lib/payments';
import { AppText, Button, DateTimeField, Header, Icon, Input, Screen, Select, useToast } from '@/components/ui';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { TAX_RATE, useEventsStore, useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { PaymentBrandIcon, PaymentMethodSheet, PLATFORM_PAYMENT_METHODS } from '../../marketing/components/PaymentMethodSheet';
import { parseMoney } from '../../utils';
import { WizardHeading } from '../../shared/WizardHeading';
import { useBusy } from '../useBusy';

const DURATIONS = ['1 Day', '3 Days', '7 Days', '14 Days'].map((d) => ({ value: d, label: d }));
const DAY_MS = 24 * 60 * 60 * 1000;
/** Default scheduled start: tomorrow, on the hour. */
const defaultScheduledStart = () => {
  const d = new Date(Date.now() + DAY_MS);
  d.setMinutes(0, 0, 0);
  return d;
};

const STARTS = [
  { value: 'Immediately', label: 'Immediately' },
  { value: 'Schedule', label: 'Schedule' },
];

/** Boost Event — optional paid boosting step after Review publishes the event (Figma: Review → Boost → Event Submitted). */
export function BoostStepScreen() {
  const router = useRouter();
  const toast = useToast();
  const draft = useOrganizerStore((s) => s.draft);
  const setDraft = useOrganizerStore((s) => s.setDraft);
  const addBoost = useOrganizerStore((s) => s.addBoost);

  const [duration, setDuration] = useState(draft.boost?.duration ?? '3 Days');
  const [budget, setBudget] = useState(draft.boost?.budget ?? '$150');
  const [start, setStart] = useState(draft.boost?.start ?? 'Immediately');
  const [paymentId, setPaymentId] = useState(PLATFORM_PAYMENT_METHODS[0]?.id ?? 'pm_card');
  /** API mode: pay from the marketing wallet or with one card payment (Stripe). */
  const [funding, setFunding] = useState<'wallet' | 'card'>('wallet');
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [budgetError, setBudgetError] = useState<string | undefined>();
  // R8 (API mode): when "Schedule" is picked, the organizer chooses the boost start (date + time).
  const [startAt, setStartAt] = useState<Date>(defaultScheduledStart);
  const [startError, setStartError] = useState<string | undefined>();
  const eventStart = useEventsStore((s) => s.events.find((e) => e.id === draft.id)?.startDate);
  const changeStartDate = (d: Date) => {
    const next = new Date(startAt);
    next.setFullYear(d.getFullYear(), d.getMonth(), d.getDate());
    setStartAt(next);
    setStartError(undefined);
  };
  const changeStartTime = (d: Date) => {
    const next = new Date(startAt);
    next.setHours(d.getHours(), d.getMinutes(), 0, 0);
    setStartAt(next);
    setStartError(undefined);
  };
  /** Mirrors the server checks (INVALID_START / BOOST_DOES_NOT_FIT) so the organizer sees them before paying. */
  const validateStart = () => {
    const days = parseInt(duration, 10) || 1;
    const from = start === 'Schedule' ? startAt.getTime() : Date.now();
    if (start === 'Schedule' && from <= Date.now()) return 'Pick a start time in the future';
    const evStart = eventStart ? new Date(eventStart).getTime() : NaN;
    if (Number.isFinite(evStart) && from + days * DAY_MS > evStart) return 'The boost must end before the event starts — pick an earlier start or a shorter duration';
    return undefined;
  };

  const payment = PLATFORM_PAYMENT_METHODS.find((m) => m.id === paymentId) ?? PLATFORM_PAYMENT_METHODS[0];
  const [paying, run] = useBusy();

  // API mode: boosts are fixed packages priced by duration (GET /boosts/quote), not a free budget.
  const [quote, setQuote] = useState<number | null>(null);
  useEffect(() => {
    if (!API_ENABLED) return;
    let alive = true;
    marketingApi
      .boostQuote(parseInt(duration, 10) || 1)
      .then((q) => alive && setQuote(toDollars(q.amount)))
      .catch(() => alive && setQuote(null));
    return () => {
      alive = false;
    };
  }, [duration]);

  const totals = useMemo(() => {
    // API mode: only the server's package price (never the placeholder budget).
    const amount = API_ENABLED ? (quote ?? 0) : parseMoney(budget);
    const days = parseInt(duration, 10) || 1;
    const tax = +(amount * TAX_RATE).toFixed(2);
    return { amount, days, tax, total: +(amount + tax).toFixed(2) };
  }, [budget, duration, quote]);

  const payRemote = async (eventId: string) => {
    try {
      // Every boost waits for admin review (ADM-10).
      const boost = await createBoostRemote({
        eventId,
        durationDays: parseInt(duration, 10) || 1,
        funding,
        startMode: start === 'Schedule' ? 'scheduled' : 'immediately',
        startAt: start === 'Schedule' ? startAt.toISOString() : undefined,
      });
      if (funding === 'card') {
        const key = await publishableKey();
        if (!boost.clientSecret || !key) {
          await cancelBoostRemote(boost.id).catch(() => undefined);
          throw new Error('Card payments are not available right now. Pay from your marketing wallet instead.');
        }
        const outcome = await collectPayment({ clientSecret: boost.clientSecret, publishableKey: key, label: 'Event boost' });
        if (outcome === 'cancelled') {
          await cancelBoostRemote(boost.id).catch(() => undefined);
          toast('Payment cancelled — the boost was not booked', 'info');
          return;
        }
      }
      haptic.success();
      toast('Boost submitted — pending review', 'success');
      finishWizard();
    } catch (e) {
      haptic.error();
      // Server-side validation of the start (INVALID_START / BOOST_DOES_NOT_FIT) shows under the start field.
      if (isApiError(e) && ['INVALID_START', 'BOOST_DOES_NOT_FIT', 'VALIDATION_ERROR'].includes(e.code)) setStartError(errorMessage(e));
      else toast(errorMessage(e), 'error');
    }
  };

  const pay = () => {
    if (API_ENABLED) {
      // Never "schedule" a boost locally in API mode: the boost needs the event's server id, so save the draft first.
      const invalidStart = CLIENT_VALIDATION ? validateStart() : undefined;
      setStartError(invalidStart);
      if (invalidStart) {
        haptic.error();
        return;
      }
      void run(async () => {
        let eventId = draft.id;
        if (!isRemote(eventId)) {
          try {
            await saveDraftRemote();
          } catch (e) {
            haptic.error();
            toast(publishErrorMessage(e), 'error');
            return;
          }
          eventId = useOrganizerStore.getState().draft.id;
          if (!isRemote(eventId)) {
            haptic.error();
            toast('Save your event before boosting it', 'error');
            return;
          }
        }
        await payRemote(eventId);
      });
      return;
    }
    const budgetText = budget.trim().replace(/^\$/, '');
    if (!budgetText || !/^\d+(\.\d{1,2})?$/.test(budgetText)) {
      haptic.error();
      setBudgetError('Enter a valid budget amount');
      return;
    }
    if (totals.amount <= 0) {
      haptic.error();
      setBudgetError('Budget must be greater than 0');
      return;
    }
    setBudgetError(undefined);
    const boost = { duration, budget: formatCurrency(totals.amount), start };
    setDraft({ boost });
    addBoost({ eventId: draft.id, duration, budget: totals.amount, start });
    haptic.success();
    toast(`Boost of ${formatCurrency(totals.total, { decimals: 2 })} scheduled`, 'success');
    const events = useEventsStore.getState();
    const published = events.events.find((e) => e.id === draft.id);
    if (published) events.upsertEvent({ ...published, boosted: true });
    finishWizard();
  };

  const skip = () => {
    setDraft({ boost: null });
    finishWizard();
  };

  /** The event is already saved by Review; clear the draft and show "Event Submitted". */
  const finishWizard = () => {
    const inReview = API_ENABLED && eventStatus(useOrganizerStore.getState().draft.id) === 'pending_review';
    useOrganizerStore.getState().resetDraft();
    router.replace({ pathname: '/organizer/create-event/submitted', params: inReview ? { mode: 'review' } : {} });
  };

  return (
    <Screen
      scroll
      keyboard
      footer={
        <View style={styles.footer}>
          <Button title="Boost payment" variant="white" style={styles.flex} loading={paying} onPress={pay} />
          <Button title="Skip boost" style={styles.flex} onPress={skip} />
        </View>
      }>
      <Header left="back" />
      <WizardHeading title="Boost Event" subtitle="Paid event boosting." />

      <Select label="Boost Duration" options={DURATIONS} value={duration} onChange={setDuration} sheetTitle="Boost Duration" />
      {API_ENABLED ? null : (
      <Input
        label="Budget"
        placeholder="$150"
        value={budget}
        onChangeText={(t) => {
          setBudget(t);
          if (budgetError) setBudgetError(undefined);
        }}
        keyboardType="decimal-pad"
        error={budgetError}
      />
      )}
      <Select
        label="Start"
        options={STARTS}
        value={start}
        onChange={(v) => {
          setStart(v);
          setStartError(undefined);
        }}
        sheetTitle="Start"
      />
      {API_ENABLED && start === 'Schedule' ? (
        <View style={styles.row}>
          <DateTimeField
            label="Start date"
            mode="date"
            value={startAt}
            onChange={changeStartDate}
            minimumDate={new Date()}
            containerStyle={styles.flex}
          />
          <DateTimeField label="Start time" mode="time" value={startAt} onChange={changeStartTime} containerStyle={styles.flex} />
        </View>
      ) : null}
      {API_ENABLED && startError ? (
        <AppText variant="caption" color={colors.danger} style={styles.startError}>
          {startError}
        </AppText>
      ) : null}

      <View style={styles.summary}>
        <AppText variant="h3" style={styles.summaryTitle}>
          Order Summary
        </AppText>
        <SummaryRow label="Quantity" value={`${totals.days} ${totals.days === 1 ? 'day' : 'days'}`} />
        <SummaryRow label="Tax fee" value={formatCurrency(totals.tax, { decimals: 2 })} />
        <SummaryRow label="Ticket Price" value={formatCurrency(totals.amount, { decimals: 2 })} />
        <View style={styles.divider} />
        <SummaryRow label="Total Payment" value={formatCurrency(totals.total, { decimals: 2 })} bold />
      </View>

      {API_ENABLED ? (
        <Select
          label="Pay with"
          options={[
            { value: 'wallet' as const, label: 'Marketing wallet', description: 'Uses your marketing balance' },
            { value: 'card' as const, label: 'Card', description: 'One card payment' },
          ]}
          value={funding}
          onChange={setFunding}
          sheetTitle="Pay with"
        />
      ) : (
        <>
      <AppText variant="label" style={styles.paymentLabel}>
        Payment Method
      </AppText>
      <Pressable onPress={() => setPaymentOpen(true)} style={({ pressed }) => [styles.paymentRow, pressed && styles.pressed]}>
        <View style={styles.paymentIcon}>{payment ? <PaymentBrandIcon brand={payment.brand} size={18} /> : null}</View>
        <View style={styles.flex}>
          <AppText variant="title">{payment?.label ?? 'Payment method'}</AppText>
          <AppText variant="caption" secondary>
            {payment?.last4 ? `**** **** **** ${payment.last4}` : (payment?.fee ?? 'Select a payment method')}
          </AppText>
        </View>
        <Icon name="chevron-forward" size={18} color={colors.textMuted} />
      </Pressable>
        </>
      )}

      <PaymentMethodSheet visible={paymentOpen} onClose={() => setPaymentOpen(false)} value={paymentId} onChange={setPaymentId} />
    </Screen>
  );
}

function SummaryRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.summaryRow}>
      <AppText variant={bold ? 'title' : 'body'} secondary={!bold}>
        {label}
      </AppText>
      <AppText variant={bold ? 'h3' : 'bodyMedium'}>{value}</AppText>
    </View>
  );
}

export default BoostStepScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  footer: { flexDirection: 'row', gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  startError: { marginTop: -8, marginBottom: 12 },
  summary: {
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderBottomLeftRadius: radius.md,
    borderBottomRightRadius: radius.md,
    padding: 18,
    marginTop: 4,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: colors.borderSoft,
  },
  summaryTitle: { marginBottom: 10 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 7 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 6 },
  paymentLabel: { marginBottom: 10 },
  paymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    minHeight: 64,
    marginBottom: 16,
  },
  paymentIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.85 },
});

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED, CLIENT_VALIDATION } from '@/api/config';
import { isServerId, ticketFeePreview, type TicketFeeLine } from '@/api/ext/organizerEvents';
import { AppText, Button, DateTimeField, Header, Input, Screen, Select, Stepper, useToast } from '@/components/ui';
import type { TicketType, TicketTypeOptions } from '@/data/types';
import { formatCurrency, uid } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { serviceFeeFor, useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { dateToTimeLabel, TICKET_PRESETS, timeLabelToDate, toDate, type TicketPresetKey } from '../../shared/utils';
import { useBusy } from '../useBusy';
import { useEventSetup } from '../useRemoteSetup';
import { DateTimePair, FormCard, MoneyStepper, ToggleRow, ValueRow } from '../components/FormBits';

const AGE_OPTIONS = [
  { value: 'None', label: 'None' },
  { value: '18+', label: '18+' },
  { value: '21+', label: '21+' },
];
const AREA_OPTIONS = [
  { value: 'General', label: 'General' },
  { value: 'VIP', label: 'VIP' },
  { value: 'Backstage', label: 'Backstage' },
  { value: 'Custom', label: 'Custom' },
];

const DEFAULT_MAX = 10;
const DAY = 24 * 60 * 60 * 1000;

type Errors = Partial<Record<'name' | 'price' | 'quantity' | 'limits' | 'sales' | 'password', string>>;

const money = (n: number) => formatCurrency(n, { decimals: 2 });

/**
 * Add / Edit ticket — Posh-style "Add or edit tickets" form in grouped cards (Basics, Pricing,
 * Availability & limits, Visibility & access, Advanced).
 * `?id` edits a draft ticket type; `?id&eventId` edits a live event's ticket type; no id adds one.
 * `?preset` prefills a new ticket from TICKET_PRESETS; `?groupId` adds a new ticket to that ticket group.
 * Groups, conditional rules and validity have their own screens (Manage Group / Ticket Rules / Ticket Validity);
 * the form keeps whatever those set.
 */
export function TicketTypeFormScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id, eventId, preset, groupId } = useLocalSearchParams<{ id?: string; eventId?: string; preset?: TicketPresetKey; groupId?: string }>();
  const { ticketTypes: source, ticketGroups, patch, remote } = useEventSetup(eventId);
  const draftId = useOrganizerStore((s) => s.draft.id);
  const [saving, run] = useBusy();

  const existing = useMemo(() => source.find((t) => t.id === id), [source, id]);
  const isEdit = !!existing;
  const [selfId] = useState(() => existing?.id ?? uid('tt'));

  // Initial values: existing ticket → preset → defaults.
  const init = useMemo(() => {
    const p = TICKET_PRESETS.find((x) => x.key === preset)?.values ?? {};
    const base: Partial<TicketType> = existing ?? p;
    const o: TicketTypeOptions = { ...(base.options ?? {}) };
    if (!existing && preset === 'early_bird') o.salesEnd = new Date(Date.now() + 14 * DAY).toISOString();
    if (!existing && preset === 'phase2' && source.length) {
      const prev = source[source.length - 1]!;
      o.link = { ticketTypeId: prev.id, mode: 'cant_buy_until', condition: 'sells_out' };
    }
    return { base, o };
    // Only on mount — later store updates must not reset what the organizer typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { base, o } = init;

  // Basics
  const [name, setName] = useState(base.name ?? '');
  const [description, setDescription] = useState(base.description ?? '');
  const [quantity, setQuantity] = useState(base.quantity != null ? String(base.quantity) : '');

  // Pricing
  const [price, setPrice] = useState(base.price != null ? String(base.price) : '');

  // Availability & limits
  const [limitSales, setLimitSales] = useState(!!(o.salesStart || o.salesEnd));
  const [salesStart, setSalesStart] = useState<Date | null>(toDate(o.salesStart));
  const [salesEnd, setSalesEnd] = useState<Date | null>(toDate(o.salesEnd));
  const initialMin = base.minPerOrder ?? 1;
  const initialMax = base.maxPerOrder ?? DEFAULT_MAX;
  const [limitQuantity, setLimitQuantity] = useState(o.limitQuantity ?? (initialMin !== 1 || initialMax !== DEFAULT_MAX));
  const [minPerOrder, setMinPerOrder] = useState(initialMin);
  const [maxPerOrder, setMaxPerOrder] = useState(initialMax);
  const [waitlist, setWaitlist] = useState(!!o.waitlist);

  // Visibility & access
  const [passwordOn, setPasswordOn] = useState(!!o.password);
  const [password, setPassword] = useState(o.password ?? '');
  const [hidden, setHidden] = useState(!!o.hidden);
  const [disabled, setDisabled] = useState(!!o.disabled);
  const [availableInPerson, setAvailableInPerson] = useState(!!o.availableInPerson);
  const [allowTransfers, setAllowTransfers] = useState(o.allowTransfers !== false);

  // Advanced
  const [ageRestriction, setAgeRestriction] = useState(base.ageRestriction ?? 'None');
  const [accessArea, setAccessArea] = useState(base.accessArea ?? 'General');
  const [checkoutNote, setCheckoutNote] = useState(base.checkoutNote ?? '');
  const [startTime, setStartTime] = useState<Date | null>(timeLabelToDate(base.startTime));
  const [endTime, setEndTime] = useState<Date | null>(timeLabelToDate(base.endTime));

  const [errors, setErrors] = useState<Errors>({});
  const clearError = (k: keyof Errors) => errors[k] && setErrors(({ [k]: _drop, ...rest }) => rest);

  const sold = existing?.sold ?? 0;
  const priceNum = parseFloat(price) || 0;

  // W2: the fee payer is per event — "You earn" comes from GET /events/:id/fee-preview for the event's payer
  // (shown while the price is unchanged); offline, guests pay the fee on top.
  const [serverFee, setServerFee] = useState<TicketFeeLine | undefined>();
  /** API mode: the server's amount-only fee description (e.g. "Nest platform fee: $0.70 per $10 ticket"). */
  const [feeSummary, setFeeSummary] = useState<string | undefined>();
  const feeEventId = eventId ?? draftId;
  useEffect(() => {
    if (!remote) return;
    let alive = true;
    ticketFeePreview(feeEventId)
      .then((p) => {
        if (!alive) return;
        setFeeSummary(p.summary || undefined);
        if (existing && isServerId(existing.id)) setServerFee(p.lines.get(existing.id));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote, feeEventId, existing?.id]);
  const serverLine = existing && priceNum === existing.price ? serverFee : undefined;

  const fee = serverLine ? serverLine.fees : serviceFeeFor(priceNum);
  const earn = serverLine ? serverLine.organizerNet : priceNum;
  const display = serverLine ? serverLine.buyerTotal : priceNum + fee;
  /** API mode without a server fee line (new ticket, changed price, unsaved event): no client-side fee formula. */
  const feesAtCheckout = API_ENABLED && !serverLine && priceNum > 0;

  const validate = () => {
    const e: Errors = {};
    // Price / quantity must be numbers to be sent at all; every other rule is the server's (API mode).
    if (!/^\d+(\.\d{1,2})?$/.test(price.trim())) e.price = 'Enter a valid price (e.g. 35 or 35.00)';
    if (!/^\d+$/.test(quantity.trim())) e.quantity = 'Enter a whole number';
    if (CLIENT_VALIDATION) {
      if (!name.trim()) e.name = 'Ticket name is required';
      if (!e.quantity && parseInt(quantity, 10) <= 0) e.quantity = 'Quantity must be greater than 0';
      else if (!e.quantity && parseInt(quantity, 10) < sold) e.quantity = `${sold} already sold — quantity can't go below that`;
      if (limitQuantity && minPerOrder > maxPerOrder) e.limits = 'Minimum can’t be more than maximum';
      if (limitSales) {
        if (!salesStart && !salesEnd) e.sales = 'Pick a start and/or end time';
        else if (salesStart && salesEnd && salesStart.getTime() >= salesEnd.getTime()) e.sales = 'Sales must start before they end';
      }
      if (passwordOn && !password.trim()) e.password = 'Enter a password';
    }
    setErrors(e);
    if (Object.keys(e).length) {
      haptic.error();
      toast('Fix the highlighted fields', 'error');
      return false;
    }
    return true;
  };

  const save = async () => {
    if (!validate()) return;
    // Rules / validity are edited on their own screens — carry them over (drop a link whose target is gone).
    const link = o.link && source.some((t) => t.id === o.link!.ticketTypeId) ? o.link : undefined;
    // K2 / W2 / W3 (PM): no approval, per-ticket absorb fees or manual sold-out / popular / online flags.
    const options: TicketTypeOptions = {
      validity: o.validity,
      salesStart: limitSales && salesStart ? salesStart.toISOString() : undefined,
      salesEnd: limitSales && salesEnd ? salesEnd.toISOString() : undefined,
      validUntil: o.validity ? undefined : o.validUntil,
      limitQuantity: limitQuantity || undefined,
      link,
      password: passwordOn ? password.trim() : undefined,
      hidden: hidden || undefined,
      disabled: disabled || undefined,
      availableInPerson,
      allowTransfers,
      waitlist: waitlist || undefined,
    };
    (Object.keys(options) as (keyof TicketTypeOptions)[]).forEach((k) => options[k] === undefined && delete options[k]);

    const tt: TicketType = {
      id: selfId,
      name: name.trim(),
      price: Math.round(priceNum * 100) / 100,
      quantity: parseInt(quantity, 10) || 0,
      sold,
      minPerOrder: limitQuantity ? minPerOrder : 1,
      maxPerOrder: limitQuantity ? maxPerOrder : DEFAULT_MAX,
      ageRestriction: ageRestriction === 'None' ? undefined : ageRestriction,
      description: description.trim() || undefined,
      accessArea,
      checkoutNote: checkoutNote.trim() || undefined,
      startTime: dateToTimeLabel(startTime),
      endTime: dateToTimeLabel(endTime),
      saleEnds: limitSales && salesEnd ? undefined : existing?.saleEnds,
      isGuestList: existing?.isGuestList,
      enabled: existing?.enabled ?? true,
      options,
    };
    const exists = source.some((t) => t.id === tt.id);
    const nextGroups = !exists && groupId ? ticketGroups.map((g) => (g.id === groupId ? { ...g, ticketTypeIds: [...g.ticketTypeIds, tt.id] } : g)) : undefined;
    const ok = await patch({ ticketTypes: exists ? source.map((t) => (t.id === tt.id ? tt : t)) : [...source, tt], ...(nextGroups ? { ticketGroups: nextGroups } : null) });
    if (!ok) return;
    haptic.success();
    toast(isEdit ? 'Ticket type updated' : 'Ticket type added', 'success');
    router.back();
  };

  return (
    <Screen
      scroll
      keyboard
      footer={
        <View style={styles.footer}>
          <Button title="Close" variant="surface" style={styles.flex} onPress={() => router.back()} />
          <Button title="Save" variant="white" style={styles.flex} loading={saving} onPress={() => run(save)} />
        </View>
      }>
      <Header title={isEdit ? 'Edit ticket' : 'Add ticket'} left="back" />

      {/* Basics */}
      <FormCard title="Basics">
        <Input
          label="Ticket name"
          placeholder="General Admission"
          value={name}
          onChangeText={(t) => {
            setName(t);
            clearError('name');
          }}
          error={errors.name}
          autoCapitalize="words"
        />
        <Input
          label="Description"
          placeholder="Describe what's unique about this ticket type"
          value={description}
          onChangeText={setDescription}
          multiline
          maxLength={1000}
        />
        <Input
          label="Quantity"
          placeholder="300"
          value={quantity}
          onChangeText={(t) => {
            setQuantity(t.replace(/[^0-9]/g, ''));
            clearError('quantity');
          }}
          keyboardType="number-pad"
          error={errors.quantity}
        />
        {sold > 0 ? (
          <AppText variant="caption" muted style={styles.soldNote}>
            {sold.toLocaleString('en-US')} sold so far
          </AppText>
        ) : null}
      </FormCard>

      {/* Pricing */}
      <FormCard title="Pricing">
        <AppText variant="label" style={styles.fieldLabel}>
          Ticket price
        </AppText>
        <MoneyStepper
          value={price}
          onChange={(v) => {
            setPrice(v);
            clearError('price');
          }}
          error={errors.price}
        />
        <View style={styles.breakdown}>
          {feesAtCheckout ? (
            <>
              <ValueRow label="Ticket price" value={money(priceNum)} />
              <ValueRow label="Service fee" hint={feeSummary ?? 'Fees calculated at checkout'} value="At checkout" bold last />
            </>
          ) : (
            <>
              <ValueRow label="You earn" value={money(earn)} />
              <ValueRow
                label="Service fee"
                hint={priceNum > 0 ? (serverLine ? 'Platform + processing fees' : '10% + $1.29 per ticket') : 'Free tickets have no fee'}
                value={money(fee)}
              />
              <ValueRow label="Display price" hint="What guests see" value={priceNum > 0 ? money(display) : 'Free'} bold last />
            </>
          )}
        </View>
      </FormCard>

      {/* Availability & limits */}
      <FormCard title="Availability & limits">
        <ToggleRow
          title="Limit ticket sales period"
          subtitle="Limit purchases to a specific time period"
          value={limitSales}
          onChange={(v) => {
            setLimitSales(v);
            clearError('sales');
          }}>
          <DateTimePair label="Sales start" value={salesStart} onChange={(d) => (setSalesStart(d), clearError('sales'))} />
          <DateTimePair label="Sales end" value={salesEnd} onChange={(d) => (setSalesEnd(d), clearError('sales'))} error={errors.sales} />
        </ToggleRow>
        <ToggleRow title="Limit purchase quantity" subtitle="Set minimum or maximum per order" value={limitQuantity} onChange={setLimitQuantity}>
          <View style={styles.stepRow}>
            <AppText variant="body" secondary>
              Minimum per order
            </AppText>
            <Stepper value={minPerOrder} min={1} max={99} onChange={(v) => (setMinPerOrder(v), clearError('limits'))} />
          </View>
          <View style={styles.stepRow}>
            <AppText variant="body" secondary>
              Maximum per order
            </AppText>
            <Stepper value={maxPerOrder} min={1} max={99} onChange={(v) => (setMaxPerOrder(v), clearError('limits'))} />
          </View>
          {errors.limits ? (
            <AppText variant="caption" color={colors.danger} style={styles.inlineError}>
              {errors.limits}
            </AppText>
          ) : null}
        </ToggleRow>
        <ToggleRow
          title="Waitlist"
          subtitle="Allow people to join a waitlist to buy this ticket type if more become available"
          value={waitlist}
          onChange={setWaitlist}
          last
        />
      </FormCard>

      {/* Visibility & access */}
      <FormCard title="Visibility & access">
        <ToggleRow
          title="Password protected"
          subtitle="Require a password to buy this ticket"
          value={passwordOn}
          onChange={(v) => {
            setPasswordOn(v);
            clearError('password');
          }}>
          <Input
            placeholder="Ticket password"
            value={password}
            onChangeText={(t) => {
              setPassword(t);
              clearError('password');
            }}
            autoCapitalize="none"
            autoCorrect={false}
            error={errors.password}
          />
        </ToggleRow>
        <ToggleRow title="Hide ticket" subtitle="Hide from the event page" value={hidden} onChange={setHidden} />
        <ToggleRow title="Disable ticket" subtitle="Keep the ticket visible but stop it being purchased" value={disabled} onChange={setDisabled} />
        <ToggleRow title="Available in person" subtitle="Sell this ticket at the door" value={availableInPerson} onChange={setAvailableInPerson} />
        <ToggleRow title="Allow transfers" subtitle="Attendees can transfer to another user" value={allowTransfers} onChange={setAllowTransfers} last />
      </FormCard>

      {/* Advanced */}
      <FormCard title="Advanced" subtitle="Entry restrictions and what guests see at checkout">
        <Select label="Age restriction" options={AGE_OPTIONS} value={ageRestriction} onChange={setAgeRestriction} sheetTitle="Age Restriction" />
        <Select label="Access area" options={AREA_OPTIONS} value={accessArea} onChange={setAccessArea} sheetTitle="Access Area" />
        <Input label="Note shown at checkout" placeholder="Valid ID required" value={checkoutNote} onChangeText={setCheckoutNote} />
        <View style={styles.row}>
          <DateTimeField label="Entry from" mode="time" value={startTime} onChange={setStartTime} containerStyle={styles.flex} />
          <DateTimeField label="Entry until" mode="time" value={endTime} onChange={setEndTime} containerStyle={styles.flex} />
        </View>
      </FormCard>

    </Screen>
  );
}

export default TicketTypeFormScreen;

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  flex: { flex: 1 },
  footer: { flexDirection: 'row', gap: 12 },
  soldNote: { marginTop: -8 },
  fieldLabel: { marginBottom: 8 },
  breakdown: { marginTop: 8, marginBottom: 4 },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
  inlineError: { marginTop: 4, marginLeft: 6, marginBottom: 6 },
});

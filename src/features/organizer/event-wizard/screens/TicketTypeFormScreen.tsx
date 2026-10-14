import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, BottomSheet, Button, Chip, DateTimeField, Header, IconButton, Input, Screen, Select, Stepper, useToast } from '@/components/ui';
import type { TicketLink, TicketType, TicketTypeOptions } from '@/data/types';
import { useEvent } from '@/hooks/useEvent';
import { formatCurrency, uid } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { serviceFeeFor, useEventsStore, useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { dateToTimeLabel, TICKET_PRESETS, timeLabelToDate, toDate, type TicketPresetKey } from '../../shared/utils';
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
const LINK_MODE_OPTIONS: { value: TicketLink['mode']; label: string }[] = [
  { value: 'cant_buy_until', label: "Can't buy until" },
  { value: 'hidden_until', label: 'Hidden until' },
];
const LINK_CONDITION_OPTIONS: { value: TicketLink['condition']; label: string }[] = [
  { value: 'sells_out', label: 'Sells out' },
  { value: 'sales_end', label: 'Sales end' },
];

const DEFAULT_MAX = 10;
const DAY = 24 * 60 * 60 * 1000;

type Errors = Partial<Record<'name' | 'price' | 'quantity' | 'limits' | 'sales' | 'validity' | 'link' | 'password', string>>;

const money = (n: number) => formatCurrency(n, { decimals: 2 });

/**
 * Add / Edit ticket — Posh-style "Add or edit tickets" form in grouped cards (Basics, Pricing,
 * Availability & limits, Visibility & access, Advanced).
 * `?id` edits a draft ticket type; `?id&eventId` edits a live event's ticket type; no id adds one.
 * `?preset` prefills a new ticket from TICKET_PRESETS.
 */
export function TicketTypeFormScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id, eventId, preset } = useLocalSearchParams<{ id?: string; eventId?: string; preset?: TicketPresetKey }>();
  const event = useEvent(eventId);
  const draftTypes = useOrganizerStore((s) => s.draft.ticketTypes);
  const setDraft = useOrganizerStore((s) => s.setDraft);
  const upsertTicketType = useEventsStore((s) => s.upsertTicketType);

  const source = eventId ? (event?.ticketTypes ?? []) : draftTypes;
  const existing = useMemo(() => source.find((t) => t.id === id), [source, id]);
  const isEdit = !!existing;
  // Stable id for a new ticket so the "link to another ticket" picker can exclude it.
  const [selfId] = useState(() => existing?.id ?? uid('tt'));
  const others = source.filter((t) => t.id !== selfId);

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
  const [groups, setGroups] = useState<string[]>(o.groups ?? []);
  const [groupSheet, setGroupSheet] = useState(false);
  const [newGroup, setNewGroup] = useState('');

  // Pricing
  const [price, setPrice] = useState(base.price != null ? String(base.price) : '');
  const [absorbFees, setAbsorbFees] = useState(!!o.absorbFees);

  // Availability & limits
  const [limitSales, setLimitSales] = useState(!!(o.salesStart || o.salesEnd));
  const [salesStart, setSalesStart] = useState<Date | null>(toDate(o.salesStart));
  const [salesEnd, setSalesEnd] = useState<Date | null>(toDate(o.salesEnd));
  const [limitValidity, setLimitValidity] = useState(!!o.validUntil);
  const [validUntil, setValidUntil] = useState<Date | null>(toDate(o.validUntil));
  const initialMin = base.minPerOrder ?? 1;
  const initialMax = base.maxPerOrder ?? DEFAULT_MAX;
  const [limitQuantity, setLimitQuantity] = useState(o.limitQuantity ?? (initialMin !== 1 || initialMax !== DEFAULT_MAX));
  const [minPerOrder, setMinPerOrder] = useState(initialMin);
  const [maxPerOrder, setMaxPerOrder] = useState(initialMax);
  const [linkOn, setLinkOn] = useState(!!o.link);
  const [linkMode, setLinkMode] = useState<TicketLink['mode']>(o.link?.mode ?? 'cant_buy_until');
  const [linkTarget, setLinkTarget] = useState<string | null>(o.link?.ticketTypeId ?? null);
  const [linkCondition, setLinkCondition] = useState<TicketLink['condition']>(o.link?.condition ?? 'sells_out');
  const [markedSoldOut, setMarkedSoldOut] = useState(!!o.markedSoldOut);
  const [waitlist, setWaitlist] = useState(!!o.waitlist);

  // Visibility & access
  const [passwordOn, setPasswordOn] = useState(!!o.password);
  const [password, setPassword] = useState(o.password ?? '');
  const [hidden, setHidden] = useState(!!o.hidden);
  const [disabled, setDisabled] = useState(!!o.disabled);
  const [availableOnline, setAvailableOnline] = useState(o.availableOnline !== false);
  const [availableInPerson, setAvailableInPerson] = useState(!!o.availableInPerson);
  const [allowTransfers, setAllowTransfers] = useState(o.allowTransfers !== false);
  const [requireApproval, setRequireApproval] = useState(!!o.requireApproval);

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
  const fee = serviceFeeFor(priceNum);
  const earn = absorbFees ? Math.max(0, priceNum - fee) : priceNum;
  const display = absorbFees ? priceNum : priceNum + fee;

  const knownGroups = useMemo(() => {
    const set = new Set<string>(['Early Bird', 'Tiers', 'Tables', 'VIP']);
    source.forEach((t) => t.options?.groups?.forEach((g) => set.add(g)));
    groups.forEach((g) => set.add(g));
    return [...set];
  }, [source, groups]);

  const addGroup = () => {
    const g = newGroup.trim();
    if (!g) return;
    haptic.selection();
    if (!groups.includes(g)) setGroups([...groups, g]);
    setNewGroup('');
  };

  const validate = () => {
    const e: Errors = {};
    if (!name.trim()) e.name = 'Ticket name is required';
    if (!/^\d+(\.\d{1,2})?$/.test(price.trim())) e.price = 'Enter a valid price (e.g. 35 or 35.00)';
    if (!/^\d+$/.test(quantity.trim())) e.quantity = 'Enter a whole number';
    else if (parseInt(quantity, 10) <= 0) e.quantity = 'Quantity must be greater than 0';
    else if (parseInt(quantity, 10) < sold) e.quantity = `${sold} already sold — quantity can't go below that`;
    if (limitQuantity && minPerOrder > maxPerOrder) e.limits = 'Minimum can’t be more than maximum';
    if (limitSales) {
      if (!salesStart && !salesEnd) e.sales = 'Pick a start and/or end time';
      else if (salesStart && salesEnd && salesStart.getTime() >= salesEnd.getTime()) e.sales = 'Sales must start before they end';
    }
    if (limitValidity && !validUntil) e.validity = 'Pick when tickets stop being valid';
    if (linkOn) {
      if (!linkTarget) e.link = 'Choose the ticket to link to';
      else if (linkTarget === selfId) e.link = 'A ticket can’t be linked to itself';
      else if (!source.some((t) => t.id === linkTarget)) e.link = 'That ticket no longer exists';
    }
    if (passwordOn && !password.trim()) e.password = 'Enter a password';
    setErrors(e);
    if (Object.keys(e).length) {
      haptic.error();
      toast('Fix the highlighted fields', 'error');
      return false;
    }
    return true;
  };

  const save = () => {
    if (!validate()) return;
    const options: TicketTypeOptions = {
      groups: groups.length ? groups : undefined,
      absorbFees: absorbFees || undefined,
      salesStart: limitSales && salesStart ? salesStart.toISOString() : undefined,
      salesEnd: limitSales && salesEnd ? salesEnd.toISOString() : undefined,
      validUntil: limitValidity && validUntil ? validUntil.toISOString() : undefined,
      limitQuantity: limitQuantity || undefined,
      link: linkOn && linkTarget ? { ticketTypeId: linkTarget, mode: linkMode, condition: linkCondition } : undefined,
      password: passwordOn ? password.trim() : undefined,
      hidden: hidden || undefined,
      disabled: disabled || undefined,
      availableOnline,
      availableInPerson,
      allowTransfers,
      requireApproval: requireApproval || undefined,
      markedSoldOut: markedSoldOut || undefined,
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
    if (eventId) {
      upsertTicketType(eventId, tt);
    } else {
      const exists = draftTypes.some((t) => t.id === tt.id);
      setDraft({ ticketTypes: exists ? draftTypes.map((t) => (t.id === tt.id ? tt : t)) : [...draftTypes, tt] });
    }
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
          <Button title="Save" variant="white" style={styles.flex} onPress={save} />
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
        <View style={styles.row}>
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
            containerStyle={styles.flex}
          />
          <Input
            label="Ticket group(s)"
            placeholder="Select groups"
            value={groups.join(', ')}
            onPressField={() => setGroupSheet(true)}
            containerStyle={styles.flex}
            numberOfLines={1}
          />
        </View>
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
          <ValueRow label="You earn" hint={absorbFees ? 'After the service fee you absorb' : undefined} value={money(earn)} />
          <ValueRow label="Service fee" hint={priceNum > 0 ? '10% + $1.29 per ticket' : 'Free tickets have no fee'} value={money(fee)} />
          <ValueRow label="Display price" hint="What guests see" value={priceNum > 0 ? money(display) : 'Free'} bold last />
        </View>
        <ToggleRow title="Absorb fees" subtitle="Pay the service fee yourself so guests see the ticket price only" value={absorbFees} onChange={setAbsorbFees} last />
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
        <ToggleRow title="Limit ticket validity" subtitle="Disable tickets after a certain time" value={limitValidity} onChange={setLimitValidity}>
          <DateTimePair label="Valid until" value={validUntil} onChange={(d) => (setValidUntil(d), clearError('validity'))} error={errors.validity} />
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
          title="Link to another ticket"
          subtitle="Control when this ticket can be bought or shown, based on another ticket's sales"
          value={linkOn}
          onChange={(v) => {
            if (v && others.length === 0) {
              haptic.error();
              toast('Add another ticket type first', 'error');
              return;
            }
            setLinkOn(v);
            clearError('link');
          }}>
          <AppText variant="captionMedium" secondary style={styles.linkTitle}>
            {(name.trim() || 'THIS TICKET').toUpperCase()}
          </AppText>
          <View style={styles.row}>
            <Select options={LINK_MODE_OPTIONS} value={linkMode} onChange={setLinkMode} sheetTitle="Rule" containerStyle={styles.flex} />
            <Select
              options={others.map((t) => ({ value: t.id, label: t.name }))}
              value={linkTarget}
              onChange={(v) => (setLinkTarget(v), clearError('link'))}
              placeholder="Ticket"
              sheetTitle="Linked ticket"
              containerStyle={styles.flex}
            />
          </View>
          <View style={styles.row}>
            <Select options={LINK_CONDITION_OPTIONS} value={linkCondition} onChange={setLinkCondition} sheetTitle="Condition" containerStyle={styles.flex} />
            <IconButton
              name="trash-outline"
              size={44}
              iconSize={18}
              color={colors.danger}
              backgroundColor={colors.dangerSoft}
              onPress={() => {
                haptic.light();
                setLinkOn(false);
                setLinkTarget(null);
              }}
              accessibilityLabel="Remove ticket link"
              style={styles.trash}
            />
          </View>
          {errors.link ? (
            <AppText variant="caption" color={colors.danger} style={styles.inlineError}>
              {errors.link}
            </AppText>
          ) : null}
        </ToggleRow>
        <ToggleRow title="Mark as sold out" subtitle="Disable additional sales" value={markedSoldOut} onChange={setMarkedSoldOut} />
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
        <ToggleRow title="Available online" subtitle="Let guests buy this ticket on your event page" value={availableOnline} onChange={setAvailableOnline} />
        <ToggleRow title="Available in person" subtitle="Sell this ticket at the door" value={availableInPerson} onChange={setAvailableInPerson} />
        <ToggleRow title="Allow transfers" subtitle="Attendees can transfer to another user" value={allowTransfers} onChange={setAllowTransfers} />
        <ToggleRow title="Require approval" subtitle="Purchases require organizer approval" value={requireApproval} onChange={setRequireApproval} last />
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

      <BottomSheet visible={groupSheet} onClose={() => setGroupSheet(false)} title="Ticket groups" scroll>
        <AppText secondary style={styles.sheetCopy}>
          Group related tickets (tiers, tables, early bird) so they show together.
        </AppText>
        <View style={styles.chips}>
          {knownGroups.map((g) => {
            const on = groups.includes(g);
            return <Chip key={g} label={g} size="sm" selected={on} onPress={() => setGroups(on ? groups.filter((x) => x !== g) : [...groups, g])} />;
          })}
        </View>
        <View style={styles.row}>
          <Input placeholder="New group name" value={newGroup} onChangeText={setNewGroup} onSubmitEditing={addGroup} returnKeyType="done" containerStyle={styles.flex} />
          <Button title="Create" size="md" fullWidth={false} onPress={addGroup} disabled={!newGroup.trim()} style={styles.createBtn} />
        </View>
        <Button title="Done" variant="white" onPress={() => setGroupSheet(false)} />
      </BottomSheet>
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
  linkTitle: { marginBottom: 10, letterSpacing: 0.5 },
  trash: { marginTop: 3 },
  sheetCopy: { marginBottom: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  createBtn: { height: 52, paddingHorizontal: 20 },
});

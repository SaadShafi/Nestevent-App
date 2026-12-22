import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';

import { StyleSheet, View } from 'react-native';

import { API_ENABLED, CLIENT_VALIDATION, errorMessage, isApiError, serverFieldErrors } from '@/api';
import { createPromoRemote, updatePromoRemote, type OrgPromoCode } from '@/api/ext/organizerBusiness';
import { AppText, Button, Chip, DateTimeField, Header, Input, Screen, Select, useToast } from '@/components/ui';
import type { PromoCode } from '@/data/types';
import { useMyEvents } from '@/features/organizer/hooks';
import { haptic } from '@/lib/haptics';
import { useEventsStore, useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { MarketingEventCard } from '../components/MarketingEventCard';

type DiscountType = PromoCode['discountType'];
type AppliesTo = 'all' | 'selected';

const DISCOUNT_TYPES: { value: DiscountType; label: string }[] = [
  { value: 'percentage', label: 'Percentage' },
  { value: 'fixed', label: 'Fixed' },
];
const APPLIES_TO: { value: AppliesTo; label: string }[] = [
  { value: 'all', label: 'All tickets' },
  { value: 'selected', label: 'Selected ticket types' },
];

const appliesValue = (label: string): AppliesTo => (label === 'All tickets' ? 'all' : 'selected');
const appliesLabel = (v: AppliesTo) => (v === 'all' ? 'All tickets' : 'Selected ticket types');

/** Create / edit (?id=) a promo code. `?eventId=` locks the code to that event (shown on top, no selector). */
export function CreatePromoCodeScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id, eventId } = useLocalSearchParams<{ id?: string; eventId?: string }>();
  const existing = useOrganizerStore((s) => s.promoCodes.find((p) => p.id === id)) as OrgPromoCode | undefined;
  // API mode: a promo code always belongs to one event; without `?eventId=` the organizer picks it here.
  const [pickedEventId, setPickedEventId] = useState<string | null>(null);
  const event = useEventsStore((s) => {
    const target = eventId ?? existing?.eventId ?? pickedEventId;
    return target ? s.events.find((e) => e.id === target) : undefined;
  });
  const myEvents = useMyEvents();
  const eventOptions = useMemo(() => myEvents.map((e) => ({ value: e.id, label: e.title })), [myEvents]);
  const pickEvent = API_ENABLED && !eventId && !existing;
  const [ticketIds, setTicketIds] = useState<string[]>(existing?.appliesToTicketTypeIds ?? []);
  const [saving, setSaving] = useState(false);
  const addPromo = useOrganizerStore((s) => s.addPromo);
  const updatePromo = useOrganizerStore((s) => s.updatePromo);

  const [code, setCode] = useState(existing?.code ?? '');
  const [discountType, setDiscountType] = useState<DiscountType>(existing?.discountType ?? 'percentage');
  const [value, setValue] = useState(existing ? String(existing.value) : '');
  const [appliesTo, setAppliesTo] = useState<AppliesTo>(existing ? appliesValue(existing.appliesTo) : 'all');
  const [usageLimit, setUsageLimit] = useState(existing ? String(existing.usageLimit) : '');
  const [perUserLimit, setPerUserLimit] = useState(existing ? String(existing.perUserLimit) : '');
  const [starts, setStarts] = useState<Date | null>(existing ? new Date(existing.starts) : null);
  const [expires, setExpires] = useState<Date | null>(existing ? new Date(existing.expires) : null);
  const [errors, setErrors] = useState<{ event?: string; tickets?: string; code?: string; value?: string; usageLimit?: string; perUserLimit?: string; starts?: string; expires?: string }>({});
  const clearError = (key: keyof typeof errors) => setErrors((e) => (e[key] ? { ...e, [key]: undefined } : e));

  const submit = () => {
    const next: typeof errors = {};
    const cleanCode = code.trim().toUpperCase();
    const num = parseFloat(value);
    // Numbers must parse to be sent; every other rule is checked by the server in API mode (shown under the fields).
    if (value.trim() && !/^\d+(\.\d{1,2})?$/.test(value.trim())) next.value = 'Enter a numeric discount value';
    if (usageLimit.trim() && !/^\d+$/.test(usageLimit.trim())) next.usageLimit = 'Enter a whole number';
    if (perUserLimit.trim() && !/^\d+$/.test(perUserLimit.trim())) next.perUserLimit = 'Enter a whole number';
    // The promo is created under an event (POST /events/:id/promo-codes).
    if (API_ENABLED && !event) next.event = 'Select an event';
    if (CLIENT_VALIDATION) {
      if (!cleanCode) next.code = 'Enter a promo code';
      // X2: the server accepts 4–20 characters.
      else if (!/^[A-Z0-9_-]{4,20}$/.test(cleanCode)) next.code = 'Use 4–20 letters or numbers';
      if (!value.trim()) next.value = 'Enter a numeric discount value';
      else if (!next.value && num <= 0) next.value = 'Discount must be greater than 0';
      else if (!next.value && discountType === 'percentage' && num > 100) next.value = 'Percentage cannot exceed 100%';
      if (!next.usageLimit && !(parseInt(usageLimit, 10) >= 1)) next.usageLimit = 'Enter a whole number of 1 or more';
      if (!next.perUserLimit && !(parseInt(perUserLimit, 10) >= 1)) next.perUserLimit = 'Enter a whole number of 1 or more';
      if (!starts) next.starts = 'Pick a start date';
      if (!expires) next.expires = 'Pick an expiry date';
      if (starts && expires && expires.getTime() <= starts.getTime()) next.expires = 'Expiry must be after the start date';
    }
    setErrors(next);
    if (Object.keys(next).length || (CLIENT_VALIDATION && (!starts || !expires))) {
      haptic.error();
      return;
    }
    const base = {
      code: cleanCode,
      discountType,
      value: num,
      appliesTo: appliesLabel(appliesTo),
      eligible: appliesTo === 'all' ? 'All tickets' : (existing?.eligible ?? 'GA · VIP'),
      usageLimit: parseInt(usageLimit, 10),
      perUserLimit: parseInt(perUserLimit, 10),
      starts: starts?.toISOString() ?? '',
      expires: expires?.toISOString() ?? '',
    };
    if (API_ENABLED) {
      void saveRemote({
        code: cleanCode,
        discountType,
        value: num,
        appliesToTicketTypeIds: appliesTo === 'all' ? [] : ticketIds,
        usageLimit: Number.isNaN(base.usageLimit) ? (undefined as unknown as number) : base.usageLimit,
        perUserLimit: Number.isNaN(base.perUserLimit) ? (undefined as unknown as number) : base.perUserLimit,
        startsAt: base.starts || (undefined as unknown as string),
        expiresAt: base.expires || (undefined as unknown as string),
      });
      return;
    }
    haptic.success();
    if (existing) {
      updatePromo({ ...existing, ...base });
      toast('Promo code updated', 'success');
      router.back();
      return;
    }
    const promo = addPromo({ ...base, eventId: event?.id });
    toast('Promo code created', 'success');
    router.replace(`/organizer/marketing/promo-codes/${promo.id}${eventId ? `?eventId=${eventId}` : ''}`);
  };

  const saveRemote = async (input: Parameters<typeof createPromoRemote>[1]) => {
    setSaving(true);
    try {
      if (existing) {
        await updatePromoRemote(existing.id, input);
        haptic.success();
        toast('Promo code updated', 'success');
        router.back();
        return;
      }
      const promo = await createPromoRemote(event!.id, input);
      haptic.success();
      toast('Promo code created', 'success');
      router.replace(`/organizer/marketing/promo-codes/${promo.id}${eventId ? `?eventId=${eventId}` : ''}`);
    } catch (e) {
      haptic.error();
      // 409 PROMO_CODE_EXISTS: the code is already used on this event (case-insensitive).
      if (isApiError(e) && e.code === 'PROMO_CODE_EXISTS') setErrors((x) => ({ ...x, code: 'This code already exists for this event' }));
      else {
        const { fields, other } = serverFieldErrors(
          e,
          { startsAt: 'starts', expiresAt: 'expires', appliesToTicketTypeIds: 'tickets' },
          'Could not save the promo code',
          ['code', 'value', 'usageLimit', 'perUserLimit', 'starts', 'expires', 'tickets'] as const,
        );
        setErrors((x) => ({ ...x, ...fields }));
        if (other) toast(other, 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen scroll keyboard footer={<Button title={existing ? 'Save changes' : 'Create promo'} variant="white" loading={saving} onPress={submit} />}>
      <Header title={existing ? 'Edit Promo Code' : 'Create Promo Code'} />
      {pickEvent ? (
        <Select
          outlined
          label="Event"
          placeholder="Select event"
          options={eventOptions}
          value={pickedEventId}
          onChange={(v) => {
            setPickedEventId(v);
            setTicketIds([]);
            clearError('event');
          }}
          error={errors.event}
        />
      ) : event ? (
        <MarketingEventCard event={event} style={styles.event} />
      ) : null}
      <Input
        outlined
        label="Code"
        placeholder="NEST10"
        value={code}
        onChangeText={(t) => {
          setCode(t.toUpperCase());
          clearError('code');
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={20}
        error={errors.code}
      />
      <Select
        outlined
        label="Discount type"
        placeholder="Percentage / Fixed"
        options={DISCOUNT_TYPES}
        value={discountType}
        onChange={(v) => {
          setDiscountType(v);
          clearError('value');
        }}
      />
      <Input
        outlined
        label="Discount value"
        placeholder={discountType === 'percentage' ? '10%' : '$25'}
        value={value}
        onChangeText={(t) => {
          setValue(t);
          clearError('value');
        }}
        keyboardType="decimal-pad"
        error={errors.value}
      />
      <Select outlined label="Applies to" placeholder="All tickets / Selected ticket types" options={APPLIES_TO} value={appliesTo} onChange={setAppliesTo} />
      {API_ENABLED && appliesTo === 'selected' ? (
        <View style={styles.tickets}>
          {(event?.ticketTypes ?? []).map((t) => (
            <Chip
              key={t.id}
              label={t.name}
              selected={ticketIds.includes(t.id)}
              onPress={() => {
                setTicketIds((cur) => (cur.includes(t.id) ? cur.filter((x) => x !== t.id) : [...cur, t.id]));
                clearError('tickets');
              }}
            />
          ))}
          {!event ? (
            <AppText variant="caption" secondary>
              Select an event first.
            </AppText>
          ) : null}
          {errors.tickets ? (
            <AppText variant="caption" color={colors.danger} style={styles.full}>
              {errors.tickets}
            </AppText>
          ) : null}
        </View>
      ) : null}
      <Input
        outlined
        label="Usage limit"
        placeholder="500"
        value={usageLimit}
        onChangeText={(t) => {
          setUsageLimit(t);
          clearError('usageLimit');
        }}
        keyboardType="number-pad"
        error={errors.usageLimit}
      />
      <Input
        outlined
        label="Per-user limit"
        placeholder="1"
        value={perUserLimit}
        onChangeText={(t) => {
          setPerUserLimit(t);
          clearError('perUserLimit');
        }}
        keyboardType="number-pad"
        error={errors.perUserLimit}
      />
      <DateTimeField
        outlined
        label="Starts"
        placeholder="Aug 1"
        value={starts}
        onChange={(d) => {
          setStarts(d);
          clearError('starts');
          clearError('expires');
        }}
        error={errors.starts}
      />
      <DateTimeField
        outlined
        label="Expires"
        placeholder="Aug 29"
        value={expires}
        onChange={(d) => {
          setExpires(d);
          clearError('expires');
        }}
        minimumDate={starts ?? undefined}
        error={errors.expires}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  event: { marginBottom: 16 },
  tickets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: -4, marginBottom: 16 },
  full: { width: '100%' },
});

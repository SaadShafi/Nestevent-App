import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RadioTile } from '@/components/ticketing';
import { CLIENT_VALIDATION } from '@/api/config';
import { AppText, Button, Chip, Header, Input, Screen, useToast } from '@/components/ui';
import type { CustomFee } from '@/data/types';
import { uid } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { colors } from '@/theme';

import { useBusy } from '../../event-wizard/useBusy';
import { useEventSetup } from '../../event-wizard/useRemoteSetup';

/** Figma "Add Custom Fee": name, Fixed / Percentage, amount, and Entire Event vs Specific Ticket Types. `?id` edits. */
export function CustomFeeFormScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id, eventId } = useLocalSearchParams<{ id?: string; eventId?: string }>();
  const { checkout, ticketTypes, patchCheckout } = useEventSetup(eventId);
  const existing = checkout.customFees.find((f) => f.id === id);

  const [name, setName] = useState(existing?.name ?? '');
  const [type, setType] = useState<CustomFee['type']>(existing?.type ?? 'fixed');
  const [amount, setAmount] = useState(existing ? (existing.type === 'fixed' ? existing.amount.toFixed(2) : String(existing.amount)) : '');
  const [scope, setScope] = useState<'all' | 'specific'>(existing?.appliesTo?.length ? 'specific' : 'all');
  const [selected, setSelected] = useState<string[]>(existing?.appliesTo ?? []);
  const [errors, setErrors] = useState<{ name?: string; amount?: string; scope?: string }>({});

  const [saving, run] = useBusy();
  const save = async () => {
    const e: typeof errors = {};
    const n = parseFloat(amount);
    // The amount must be a number to be sent; the other rules are the server's in API mode.
    if (!/^\d+(\.\d{1,2})?$/.test(amount.trim())) e.amount = 'Enter a numeric amount';
    if (CLIENT_VALIDATION) {
      if (!name.trim()) e.name = 'Give the fee a name';
      if (!e.amount && !(n > 0)) e.amount = 'Enter an amount greater than 0';
      else if (!e.amount && type === 'percentage' && n > 100) e.amount = 'Percentage can’t exceed 100%';
      if (scope === 'specific' && selected.length === 0) e.scope = 'Select at least one ticket type';
    }
    setErrors(e);
    if (Object.keys(e).length) {
      haptic.error();
      return;
    }
    const fee: CustomFee = {
      id: existing?.id ?? uid('fee'),
      name: name.trim(),
      type,
      amount: n,
      // W4: a fixed fee is charged per eligible paid ticket (never once per order).
      perTicket: type === 'fixed',
      enabled: existing?.enabled ?? true,
      appliesTo: scope === 'specific' ? selected : undefined,
    };
    const fees = checkout.customFees;
    if (!(await patchCheckout({ customFees: existing ? fees.map((f) => (f.id === fee.id ? fee : f)) : [...fees, fee] }))) return;
    haptic.success();
    toast(existing ? 'Fee updated' : 'Fee added', 'success');
    router.back();
  };

  return (
    <Screen scroll keyboard footer={<Button title="Save Fee" variant="white" loading={saving} onPress={() => run(save)} />}>
      <Header title={existing ? 'Edit Custom Fee' : 'Add Custom Fee'} />

      <Input
        label="Fee Name"
        placeholder="Facility Fee"
        value={name}
        onChangeText={(t) => {
          setName(t);
          if (errors.name) setErrors({ ...errors, name: undefined });
        }}
        error={errors.name}
        autoCapitalize="words"
      />

      <AppText variant="label" style={styles.label}>
        Calculation Type
      </AppText>
      <View style={styles.row}>
        <RadioTile label="Fixed Amount" selected={type === 'fixed'} onPress={() => setType('fixed')} style={styles.flex} />
        <RadioTile label="Percentage" selected={type === 'percentage'} onPress={() => setType('percentage')} style={styles.flex} />
      </View>

      <Input
        label="Amount"
        placeholder={type === 'fixed' ? '$5.00' : '3%'}
        value={amount}
        onChangeText={(t) => {
          setAmount(t.replace(/[^0-9.]/g, ''));
          if (errors.amount) setErrors({ ...errors, amount: undefined });
        }}
        keyboardType="decimal-pad"
        error={errors.amount}
        left={type === 'fixed' && amount ? <AppText variant="body">$</AppText> : undefined}
        right={type === 'percentage' && amount ? <AppText variant="body">%</AppText> : undefined}
      />

      <AppText variant="label" style={styles.label}>
        Apply To
      </AppText>
      <RadioTile label="Entire Event" caption="(All ticket types)" selected={scope === 'all'} onPress={() => setScope('all')} style={styles.applyTile} />
      <RadioTile
        label="Specific Ticket Types"
        caption="(Select ticket types)"
        selected={scope === 'specific'}
        onPress={() => setScope('specific')}
        style={styles.applyTile}
      />
      {scope === 'specific' ? (
        <View style={styles.chips}>
          {ticketTypes.map((t) => {
            const on = selected.includes(t.id);
            return (
              <Chip
                key={t.id}
                label={t.name}
                size="sm"
                selected={on}
                onPress={() => {
                  setSelected(on ? selected.filter((x) => x !== t.id) : [...selected, t.id]);
                  if (errors.scope) setErrors({ ...errors, scope: undefined });
                }}
              />
            );
          })}
        </View>
      ) : null}
      {errors.scope ? (
        <AppText variant="caption" color={colors.danger} style={styles.error}>
          {errors.scope}
        </AppText>
      ) : null}
    </Screen>
  );
}

export default CustomFeeFormScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  label: { marginBottom: 10 },
  row: { flexDirection: 'row', gap: 10, marginBottom: 18 },
  applyTile: { marginBottom: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  error: { marginTop: 8, marginLeft: 6 },
});

import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';

import { errorMessage, CLIENT_VALIDATION } from '@/api';
import { AppText, BottomSheet, Button, Input, Select, useToast } from '@/components/ui';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { parseMoney } from '../../utils';
import { maskAccount } from '../utils';

type Props = {
  visible: boolean;
  onClose: () => void;
  /**
   * API mode (F9/B4): the server decides the limits and pays out to the Stripe Express account, so there is
   * no bank picker. Amounts are in dollars.
   */
  remote?: { max: number; min: number; submit: (dollars: number) => Promise<void> };
};

/** My Wallet → Withdraw: amount + destination bank account, validated against the balance. */
export function WithdrawSheet({ visible, onClose, remote }: Props) {
  const toast = useToast();
  const balance = useOrganizerStore((s) => s.walletBalance);
  const bankAccounts = useOrganizerStore((s) => s.bankAccounts);
  const withdraw = useOrganizerStore((s) => s.withdraw);

  const [amount, setAmount] = useState('');
  const [bankId, setBankId] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ amount?: string; bank?: string }>({});
  const [busy, setBusy] = useState(false);
  const limit = remote ? remote.max : balance;

  const bankOptions = useMemo(
    () => bankAccounts.map((b) => ({ value: b.id, label: `${b.holder} · ${maskAccount(b.number)}` })),
    [bankAccounts],
  );

  useEffect(() => {
    if (!visible) return;
    setAmount('');
    setErrors({});
    setBankId(bankAccounts.find((b) => b.isDefault)?.id ?? bankAccounts[0]?.id ?? null);
  }, [visible, bankAccounts]);

  const submit = async () => {
    const value = parseMoney(amount);
    const next: typeof errors = {};
    // API mode: the withdrawal call checks the amount (minimum, balance) and its message shows under the field.
    if (CLIENT_VALIDATION) {
      if (value <= 0) next.amount = 'Enter an amount to withdraw';
      else if (value > limit) next.amount = `Amount exceeds your balance of ${formatCurrency(limit, { decimals: 2 })}`;
    }
    if (!remote && !bankId) next.bank = 'Select a bank account';
    setErrors(next);
    if (Object.keys(next).length) {
      haptic.error();
      return;
    }
    if (remote) {
      setBusy(true);
      try {
        await remote.submit(+value.toFixed(2));
      } catch (e) {
        haptic.error();
        setErrors({ amount: errorMessage(e, 'Could not request the withdrawal') });
        return;
      } finally {
        setBusy(false);
      }
      haptic.success();
      toast(`Withdrawal of ${formatCurrency(value, { decimals: 2 })} requested`, 'success');
      onClose();
      return;
    }
    withdraw(+value.toFixed(2));
    haptic.success();
    toast(`Withdrawal of ${formatCurrency(value, { decimals: 2 })} requested`, 'success');
    onClose();
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Withdraw">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.balance}>
          <AppText variant="caption" secondary>
            Available balance
          </AppText>
          <AppText variant="h2" color={colors.primary}>
            {formatCurrency(limit, { decimals: 2 })}
          </AppText>
          {remote ? (
            <AppText variant="caption" secondary>
              Paid out to your Stripe payout account · minimum {formatCurrency(remote.min, { decimals: 2 })}
            </AppText>
          ) : null}
        </View>
        <Input
          label="Amount"
          placeholder="0.00"
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          left={<AppText secondary>$</AppText>}
          error={errors.amount}
        />
        {remote ? null : (
        <Select
          label="Bank account"
          placeholder="Select bank account"
          sheetTitle="Select bank account"
          options={bankOptions}
          value={bankId}
          onChange={setBankId}
          error={errors.bank}
        />
        )}
        <Button title="Withdraw" variant="white" onPress={submit} loading={busy} />
      </KeyboardAvoidingView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  balance: { marginBottom: 16, gap: 2 },
});

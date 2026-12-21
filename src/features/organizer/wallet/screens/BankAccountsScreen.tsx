import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { AppText, Button, EmptyState, Header, MCIcon, Screen, useToast } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { useRemoteWallet } from '../useRemoteWallet';

/**
 * B4 (PM decision): with the API, bank details are entered on Stripe Express — there are no bank-account
 * endpoints. This screen opens onboarding (first time) or the Express dashboard (change bank details).
 */
function StripePayoutAccount() {
  const toast = useToast();
  const remote = useRemoteWallet();
  const [busy, setBusy] = useState(false);
  const payout = remote.wallet?.payoutAccount;
  const notOwner = remote.wallet?.withdrawal?.reasons.includes('NOT_OWNER');
  const open = async () => {
    setBusy(true);
    try {
      await remote.openPayoutAccount();
    } catch (e) {
      toast(errorMessage(e, 'Could not open payout setup'), 'error');
    } finally {
      setBusy(false);
    }
  };
  const status = !payout
    ? remote.error ?? 'Loading…'
    : payout.onboardingRequired
      ? 'No payout account connected yet.'
      : payout.payoutsEnabled
        ? 'Payouts are enabled. Manage your bank account on Stripe.'
        : 'Stripe is still verifying your details.';
  return (
    <Screen
      scroll
      footer={
        payout && !notOwner ? (
          <Button title={payout.onboardingRequired ? 'Connect payouts' : 'Manage payouts'} variant="white" loading={busy} onPress={open} />
        ) : undefined
      }>
      <Header title="Payout Account" />
      <View style={styles.row}>
        <View style={styles.iconWrap}>
          <MCIcon name="bank-outline" size={20} color={colors.primary} />
        </View>
        <View style={styles.text}>
          <AppText variant="title">Stripe Express</AppText>
          <AppText variant="caption" secondary>
            {notOwner ? 'Only the organization owner can manage payouts.' : status}
          </AppText>
        </View>
      </View>
    </Screen>
  );
}

/** Settings → Bank Accounts: saved payout accounts; tap a row to make it the default. */
export function BankAccountsScreen() {
  return API_ENABLED ? <StripePayoutAccount /> : <LocalBankAccounts />;
}

function LocalBankAccounts() {
  const router = useRouter();
  const bankAccounts = useOrganizerStore((s) => s.bankAccounts);
  const setDefaultBank = useOrganizerStore((s) => s.setDefaultBank);

  return (
    <Screen scroll footer={<Button title="Add Bank Details" variant="white" onPress={() => router.push('/organizer/wallet/add-bank')} />}>
      <Header title="Bank Accounts" />
      {bankAccounts.length === 0 ? (
        <EmptyState icon="card-outline" title="No bank accounts" message="Add a bank account to withdraw your earnings." />
      ) : (
        bankAccounts.map((b) => (
          <Pressable
            key={b.id}
            accessibilityRole="button"
            accessibilityState={{ selected: b.isDefault }}
            onPress={() => {
              if (b.isDefault) return;
              haptic.selection();
              setDefaultBank(b.id);
            }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <View style={styles.iconWrap}>
              <MCIcon name="bank-outline" size={20} color={colors.primary} />
            </View>
            <View style={styles.text}>
              <AppText variant="title" numberOfLines={1}>
                {b.holder}
              </AppText>
              <AppText variant="caption" secondary numberOfLines={1}>
                {b.bankName ? `${b.bankName} · ` : ''}{b.number}
              </AppText>
            </View>
            {b.isDefault ? <View style={styles.dot} /> : <View style={styles.dotOff} />}
          </Pressable>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 64,
    marginBottom: 10,
  },
  pressed: { opacity: 0.85 },
  iconWrap: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.black, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.primary, marginRight: 8 },
  dotOff: { width: 12, height: 12, borderRadius: 6, borderWidth: 1.5, borderColor: colors.textMuted, marginRight: 8 },
});

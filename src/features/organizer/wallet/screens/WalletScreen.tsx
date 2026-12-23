import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage, toDollars } from '@/api';
import { depositsRemote, depositToTx } from '@/api/ext/organizerBusiness';
import { AppText, Button, EmptyState, Header, Icon, Screen, SectionHeader, SegmentTabs, useToast } from '@/components/ui';
import type { Transaction } from '@/data/types';
import { formatCurrency } from '@/lib/format';
import { useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { TransactionRow } from '../components/TransactionRow';
import { WithdrawSheet } from '../components/WithdrawSheet';
import { useRemoteWallet } from '../useRemoteWallet';

type Tab = 'completed' | 'pending';
const TABS: { key: Tab; label: string }[] = [
  { key: 'completed', label: 'Transactions' },
  { key: 'pending', label: 'Pending' },
];
const PREVIEW_COUNT = 6;

/** My Wallet: balance card, Withdraw / Deposit, and a preview of the transaction history. */
export function WalletScreen() {
  const router = useRouter();
  const balance = useOrganizerStore((s) => s.walletBalance);
  const transactions = useOrganizerStore((s) => s.transactions);
  const [tab, setTab] = useState<Tab>('completed');
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const toast = useToast();
  const remote = useRemoteWallet();
  const payout = remote.wallet?.payoutAccount;
  const isOwner = !remote.wallet?.withdrawal?.reasons.includes('NOT_OWNER');
  const [connecting, setConnecting] = useState(false);

  const connectPayouts = async () => {
    setConnecting(true);
    try {
      await remote.openPayoutAccount();
    } catch (e) {
      // 503 PAYMENTS_UNAVAILABLE when the server has no Stripe keys (expected on dev servers).
      toast(errorMessage(e, 'Could not open payout setup'), 'error');
    } finally {
      setConnecting(false);
    }
  };

  const onWithdraw = () => {
    if (remote.enabled && remote.blockedReason) {
      toast(remote.blockedReason, 'error');
      return;
    }
    setWithdrawOpen(true);
  };

  // R10 (API mode): marketing deposits that aren't in the wallet ledger yet (same source as Transactions History;
  // approved ones already appear as `deposit.approve` ledger rows).
  const [deposits, setDeposits] = useState<Transaction[]>([]);
  useFocusEffect(
    useCallback(() => {
      if (!API_ENABLED) return;
      depositsRemote().then((list) => setDeposits(list.filter((d) => d.status !== 'approved').map(depositToTx)), () => setDeposits([]));
    }, []),
  );

  const rows = useMemo(() => {
    if (!API_ENABLED) return transactions.filter((t) => t.status === tab).slice(0, PREVIEW_COUNT);
    return [...deposits, ...transactions]
      .filter((t) => t.status === tab)
      .sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime())
      .slice(0, PREVIEW_COUNT);
  }, [transactions, deposits, tab]);

  return (
    <Screen scroll>
      <Header title="My Wallet" />

      <View style={styles.card}>
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(255,107,0,0.55)', 'rgba(255,107,0,0.12)', 'transparent']}
          start={{ x: 1, y: 0 }}
          end={{ x: 0.2, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.cardTop}>
          <View style={styles.walletIcon}>
            <Icon name="wallet-outline" size={18} color={colors.primary} />
          </View>
          <AppText variant="caption" secondary>
            Account balance
          </AppText>
        </View>
        <AppText variant="display" style={styles.balance}>
          {formatCurrency(balance, { decimals: 2 })}
        </AppText>
        {remote.wallet ? (
          <AppText variant="caption" secondary style={styles.pending}>
            Pending {formatCurrency(toDollars(remote.wallet.pendingEarnings), { decimals: 2 })} · Marketing {formatCurrency(toDollars(remote.wallet.marketing), { decimals: 2 })}
          </AppText>
        ) : null}
        <View style={styles.actions}>
          <Button
            title="Withdraw"
            variant="white"
            fullWidth={false}
            style={[styles.action, remote.enabled && !!remote.blockedReason && styles.dimmed]}
            onPress={onWithdraw}
          />
          <Button
            title="Deposit"
            variant="primary"
            fullWidth={false}
            style={styles.action}
            onPress={() => router.push('/organizer/wallet/select-card')}
          />
        </View>
      </View>

      {remote.error ? (
        <AppText variant="caption" secondary center style={styles.notice}>
          {remote.error}
        </AppText>
      ) : null}
      {payout && isOwner ? (
        <View style={styles.payout}>
          <Icon name={payout.payoutsEnabled ? 'checkmark-circle' : 'alert-circle-outline'} size={20} color={payout.payoutsEnabled ? colors.success : colors.primary} />
          <View style={styles.payoutText}>
            <AppText variant="title">{payout.onboardingRequired ? 'Connect payouts' : 'Payout account'}</AppText>
            <AppText variant="caption" secondary>
              {payout.onboardingRequired
                ? 'Set up your bank account with Stripe to withdraw your earnings.'
                : payout.payoutsEnabled
                  ? 'Your Stripe payout account is ready.'
                  : 'Stripe is still verifying your details.'}
            </AppText>
            {remote.stripeBalance ? (
              <AppText variant="caption" secondary>
                On Stripe: {formatCurrency(remote.stripeBalance.available, { decimals: 2 })} available · {formatCurrency(remote.stripeBalance.pending, { decimals: 2 })} on the way
              </AppText>
            ) : null}
            {remote.payoutIssue ? (
              <AppText variant="caption" style={{ color: colors.primary }}>
                {remote.payoutIssue}
              </AppText>
            ) : null}
          </View>
          <Button
            title={payout.onboardingRequired ? 'Connect' : 'Manage'}
            variant={payout.onboardingRequired ? 'primary' : 'white'}
            fullWidth={false}
            loading={connecting}
            onPress={connectPayouts}
          />
        </View>
      ) : null}

      <SegmentTabs variant="segment" items={TABS} value={tab} onChange={setTab} style={styles.tabs} />

      <SectionHeader title="My Transactions History" actionLabel="View all" onAction={() => router.push('/organizer/wallet/transactions')} />

      {rows.length === 0 ? (
        <EmptyState
          icon="receipt-outline"
          title={remote.enabled && remote.loading ? 'Loading…' : tab === 'pending' ? 'Nothing pending' : 'No transactions yet'}
          message={tab === 'pending' ? 'Deposit and withdrawal requests will show up here.' : 'Ticket payouts and transfers will show up here.'}
        />
      ) : (
        rows.map((t) => <TransactionRow key={t.id} tx={t} />)
      )}

      <WithdrawSheet
        visible={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        remote={
          remote.enabled && remote.wallet?.withdrawal
            ? { max: toDollars(remote.wallet.withdrawal.maxAmount), min: toDollars(remote.wallet.withdrawal.minimum), submit: remote.withdraw }
            : undefined
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 20,
    overflow: 'hidden',
    marginBottom: 20,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  walletIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  balance: { marginTop: 10, marginBottom: 20 },
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1 },
  tabs: { marginBottom: 8 },
  pending: { marginTop: -12, marginBottom: 16 },
  dimmed: { opacity: 0.5 },
  notice: { marginBottom: 12 },
  payout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 14,
    marginBottom: 16,
  },
  payoutText: { flex: 1, gap: 2 },
});

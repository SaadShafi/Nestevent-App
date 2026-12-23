import * as Linking from 'expo-linking';
import { useFocusEffect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useState } from 'react';

import {
  API_ENABLED,
  codeLabel,
  ensureContractLabels,
  errorMessage,
  hydrateMyOrganizations,
  organizationsApi,
  primaryOrganization,
  toDollars,
  walletApi,
  type Schema,
  type WalletDto,
} from '@/api';
import type { Transaction } from '@/data/types';
import { useOrganizerStore } from '@/store';

/** F9: one message per `withdrawal.reasons[]` code. */
export const WITHDRAW_REASON: Record<string, string> = {
  NOT_OWNER: 'Only the organization owner can withdraw.',
  ORGANIZATION_SUSPENDED: 'Withdrawals are paused while the organization is suspended.',
  PAYOUT_ACCOUNT_NOT_READY: 'Connect your payout account first.',
  OUTSTANDING_BALANCE: 'Your organization owes a balance (e.g. refunds or chargebacks); it is settled from new sales first.',
  NOTHING_AVAILABLE: 'No funds available yet. Earnings unlock 72 h after the event ends.',
  BELOW_MINIMUM: 'Your available balance is below the minimum withdrawal.',
};

type WalletTransactionDto = Schema<'WalletTransactionDto'>;

/**
 * L1: rows are display-ready — `counterparty` (buyer / Nest / bank) is who, `description` is what
 * ("Ticket sale · NG1234567"), `status` pending|settled. In-progress withdrawals are pending rows here too.
 */
function walletTx(e: WalletTransactionDto): Transaction {
  const label = e.label || codeLabel('walletTransactionTypes', e.type);
  const detail = e.description && e.description !== label ? e.description : (e.eventTitle ?? 'Wallet');
  return {
    id: e.id,
    name: e.counterparty?.name ?? label,
    avatar: e.counterparty?.avatar ?? '',
    role: e.counterparty ? e.description || label : detail,
    amount: toDollars(e.amount),
    at: e.createdAt,
    status: e.status === 'pending' ? 'pending' : 'completed',
  };
}

/** L2: the connected Stripe account's own balance (dollars, USD only). */
export type StripeBalance = { available: number; pending: number };
const usd = (list: Schema<'StripeMoneyDto'>[]) => toDollars(list.filter((m) => m.currency.toLowerCase() === 'usd').reduce((n, m) => n + m.amount, 0));

/**
 * Loads the organizer wallet from the API (B4/F9) into the organizer store so the existing wallet UI keeps
 * working, and exposes the payout-account and withdrawal-eligibility blocks. No-op in the offline build.
 */
export function useRemoteWallet() {
  const [wallet, setWallet] = useState<WalletDto | null>(null);
  const [stripeBalance, setStripeBalance] = useState<StripeBalance | null>(null);
  const [orgId, setOrgId] = useState<string | undefined>(() => primaryOrganization()?.id);
  const [loading, setLoading] = useState(API_ENABLED);
  const [error, setError] = useState<string | undefined>();
  /** Latest withdrawal problem to show on the payout card: a failed transfer, or a bank payout Stripe could not deliver. */
  const [payoutIssue, setPayoutIssue] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!API_ENABLED) return;
    setLoading(true);
    try {
      let org = primaryOrganization();
      if (!org) {
        await hydrateMyOrganizations();
        org = primaryOrganization();
      }
      setOrgId(org?.id);
      if (!org) {
        setError('Create an organization to receive payouts');
        return;
      }
      const [w, , ledger] = await Promise.all([
        walletApi.get(org.id),
        // Fallback labels for transaction types; settles before the ledger is mapped below.
        ensureContractLabels().then(() => null),
        walletApi.transactions(org.id, { limit: 50 }).catch(() => null),
      ]);
      setWallet(w);
      setError(undefined);
      useOrganizerStore.setState({
        walletBalance: toDollars(w.withdrawable ?? w.available),
        transactions: ((ledger?.data ?? []) as unknown as WalletTransactionDto[]).map(walletTx),
      });
      // Owner only, once Stripe payouts are set up (503 PAYMENTS_UNAVAILABLE without Stripe keys).
      const owner = !w.withdrawal?.reasons.includes('NOT_OWNER');
      if (owner && w.payoutAccount?.connected) {
        organizationsApi.stripeBalance(org.id).then(
          (b) => setStripeBalance({ available: usd(b.available), pending: usd(b.pending) }),
          () => setStripeBalance(null),
        );
      } else setStripeBalance(null);
      if (owner) {
        walletApi.withdrawals(org.id, { limit: 5 }).then(
          (page) => {
            const w = page.data.find((x) => x.status === 'failed' || (x.status === 'transferred' && !!x.failureReason));
            setPayoutIssue(w ? `Withdrawal of $${toDollars(w.amount).toFixed(2)}: ${w.failureReason || 'transfer failed'}` : null);
          },
          () => setPayoutIssue(null),
        );
      } else setPayoutIssue(null);
    } catch (e) {
      setError(errorMessage(e, 'Could not load your wallet'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  /** B4: Stripe Express — onboarding (first time) or the Express dashboard (change bank details). */
  const openPayoutAccount = useCallback(async () => {
    if (!orgId) throw new Error('No organization');
    const onboarding = wallet?.payoutAccount?.onboardingRequired ?? true;
    const { url } = onboarding ? await organizationsApi.stripeOnboardingLink(orgId) : await organizationsApi.stripeDashboardLink(orgId);
    await WebBrowser.openAuthSessionAsync(url, Linking.createURL('/organizer/wallet'));
    await organizationsApi.stripeStatus(orgId, true).catch(() => undefined);
    await reload();
  }, [orgId, wallet, reload]);

  const withdraw = useCallback(
    async (dollars: number) => {
      if (!orgId) throw new Error('No organization');
      await walletApi.withdraw(orgId, Math.round(dollars * 100));
      await reload();
    },
    [orgId, reload],
  );

  const blockedReason = wallet?.withdrawal && !wallet.withdrawal.canWithdraw ? wallet.withdrawal.reasons.map((r) => WITHDRAW_REASON[r] ?? r).join(' ') : undefined;

  return { enabled: API_ENABLED, wallet, stripeBalance, payoutIssue, orgId, loading, error, reload, openPayoutAccount, withdraw, blockedReason };
}

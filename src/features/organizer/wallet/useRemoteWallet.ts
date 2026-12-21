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
  type LedgerEntryDto,
  type WalletDto,
  type WithdrawalDto,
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

/** 15 server types; display text comes from GET /meta/contract → labels.walletTransactionTypes. */
const humanize = (type: string) => codeLabel('walletTransactionTypes', type);

function ledgerToTx(e: LedgerEntryDto): Transaction {
  return { id: e.id, name: humanize(e.type), avatar: '', role: e.eventId ? 'Event' : 'Wallet', amount: toDollars(e.amount), at: e.createdAt, status: 'completed' };
}
const OPEN_WITHDRAWAL = new Set<WithdrawalDto['status']>(['pending', 'on_hold', 'processing', 'transferred']);
function withdrawalToTx(w: WithdrawalDto): Transaction {
  return { id: w.id, name: 'Withdrawal', avatar: '', role: w.status.replace(/_/g, ' '), amount: -toDollars(w.amount), at: w.createdAt, status: 'pending' };
}

/**
 * Loads the organizer wallet from the API (B4/F9) into the organizer store so the existing wallet UI keeps
 * working, and exposes the payout-account and withdrawal-eligibility blocks. No-op in the offline build.
 */
export function useRemoteWallet() {
  const [wallet, setWallet] = useState<WalletDto | null>(null);
  const [orgId, setOrgId] = useState<string | undefined>(() => primaryOrganization()?.id);
  const [loading, setLoading] = useState(API_ENABLED);
  const [error, setError] = useState<string | undefined>();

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
      const [w, , ledger, withdrawals] = await Promise.all([
        walletApi.get(org.id),
        // Labels for transaction types; settles before the ledger is mapped below.
        ensureContractLabels().then(() => null),
        walletApi.transactions(org.id, { limit: 50 }).catch(() => null),
        walletApi.withdrawals(org.id, { limit: 50 }).catch(() => null),
      ]);
      setWallet(w);
      setError(undefined);
      useOrganizerStore.setState({
        walletBalance: toDollars(w.withdrawable ?? w.available),
        transactions: [
          ...(withdrawals?.data ?? []).filter((x) => OPEN_WITHDRAWAL.has(x.status)).map(withdrawalToTx),
          ...(ledger?.data ?? []).map(ledgerToTx),
        ],
      });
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

  return { enabled: API_ENABLED, wallet, orgId, loading, error, reload, openPayoutAccount, withdraw, blockedReason };
}

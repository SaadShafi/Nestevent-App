import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';

import { API_ENABLED } from '@/api';
import { depositsRemote, depositToTx } from '@/api/ext/organizerBusiness';
import { AppText, EmptyState, Header, Screen, SegmentTabs } from '@/components/ui';
import type { Transaction } from '@/data/types';
import { formatShortDate } from '@/lib/format';
import { useOrganizerStore } from '@/store';

import { DatePill } from '../components/DatePill';
import { TransactionRow } from '../components/TransactionRow';
import { useRemoteWallet } from '../useRemoteWallet';

type Tab = 'completed' | 'pending';
const TABS: { key: Tab; label: string }[] = [
  { key: 'completed', label: 'Transactions' },
  { key: 'pending', label: 'Pending' },
];

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** My Wallet → View all: full Transactions History filtered by day + Transactions / Pending. */
export function TransactionsScreen() {
  const transactions = useOrganizerStore((s) => s.transactions);
  const [tab, setTab] = useState<Tab>('completed');
  const [date, setDate] = useState(() => new Date());
  // API mode: wallet ledger (useRemoteWallet → store) plus marketing deposits not yet in it (approved ones are `deposit.approve` rows).
  const remote = useRemoteWallet();
  const [deposits, setDeposits] = useState<Transaction[]>([]);
  useFocusEffect(
    useCallback(() => {
      if (!API_ENABLED) return;
      depositsRemote().then((list) => setDeposits(list.filter((d) => d.status !== 'approved').map(depositToTx)), () => setDeposits([]));
    }, []),
  );

  const rows = useMemo(
    () => {
      const list = [...deposits, ...transactions].filter((t) => t.status === tab && sameDay(new Date(t.at), date));
      // Offline keeps the store order; API merges deposits, so order by time.
      return API_ENABLED ? list.sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime()) : list;
    },
    [transactions, deposits, tab, date],
  );

  return (
    <Screen scroll>
      <Header title="Transactions History" />
      <DatePill value={date} onChange={setDate} />
      <SegmentTabs variant="segment" items={TABS} value={tab} onChange={setTab} style={styles.tabs} />
      {remote.enabled && remote.error ? (
        <AppText variant="caption" secondary center style={styles.tabs}>
          {remote.error}
        </AppText>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState
          icon="receipt-outline"
          title={remote.enabled && remote.loading ? 'Loading…' : tab === 'pending' ? 'Nothing pending' : 'No transactions'}
          message={`No ${tab === 'pending' ? 'pending requests' : 'transactions'} on ${formatShortDate(date)}.`}
        />
      ) : (
        rows.map((t) => <TransactionRow key={t.id} tx={t} />)
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: { marginBottom: 12 },
});

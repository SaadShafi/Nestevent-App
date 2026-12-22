import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { boostStatusLabel, cancelBoostRemote, syncBoosts, type BoostReach, type OrgBoost, type OrgBoostStatus } from '@/api/ext/organizerBusiness';
import { EventCard } from '@/components/EventCard';
import { AppText, Button, ConfirmDialog, EmptyState, Header, Screen, SearchBar, SegmentTabs, useToast } from '@/components/ui';
import { formatCurrency, formatShortDate } from '@/lib/format';
import { colors } from '@/theme';
import { useEventsStore, useOrganizerStore } from '@/store';

import { StatsRow } from '../../components/StatsRow';
import { formatNumber } from '../../utils';
import { useRemoteSync } from '../useRemoteList';

type Status = OrgBoostStatus;
const TABS: { key: Status; label: string }[] = [
  // API: boosts wait for admin review first.
  ...(API_ENABLED ? [{ key: 'pending' as const, label: 'Pending review' }] : []),
  { key: 'active', label: 'Active' },
  { key: 'boosted', label: 'Boosted' },
  { key: 'rejected', label: 'Rejected' },
];

/** Boost Event list: reach stats, status tabs and boosted event cards. */
export function BoostEventsScreen() {
  const router = useRouter();
  const boosts = useOrganizerStore((s) => s.boosts);
  const events = useEventsStore((s) => s.events);
  const [tab, setTab] = useState<Status>('active');
  const [query, setQuery] = useState('');
  const toast = useToast();
  const remote = useRemoteSync(syncBoosts, [], 'Could not load boosts');
  const [cancelling, setCancelling] = useState<OrgBoost | null>(null);
  const summary = remote.result;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return boosts
      .filter((b) => b.status === tab)
      .map((b) => ({ boost: b, event: events.find((e) => e.id === b.eventId) }))
      .filter((r) => r.event && (!q || r.event.title.toLowerCase().includes(q)));
  }, [boosts, events, tab, query]);

  const stats = useMemo(() => {
    if (API_ENABLED) return null;
    const active = boosts.filter((b) => b.status !== 'rejected');
    const sent = active.reduce((n, b) => n + Math.round(b.budget * 6.7), 0);
    const failed = Math.round(sent * 0.012);
    const pending = boosts.filter((b) => b.status === 'active').length * 11;
    return { sent, delivered: Math.max(0, sent - failed - pending), failed, pending };
  }, [boosts]);

  return (
    <Screen scroll footer={<Button title="Create Boost Event" variant="white" onPress={() => router.push('/organizer/marketing/boost/create')} />}>
      <Header title="Boost Event" />
      <StatsRow
        style={styles.stats}
        items={
          stats
            ? [
                { value: formatNumber(stats.sent), label: 'Sent' },
                { value: formatNumber(stats.delivered), label: 'Delivered' },
                { value: formatNumber(stats.failed), label: 'Failed' },
                { value: formatNumber(stats.pending), label: 'Pending' },
              ]
            : [
                // API (P6): org-wide reach + total spent from GET /organizations/:orgId/boosts/summary.
                { value: formatNumber(summary?.reach.impressions ?? 0), label: 'Impressions' },
                { value: formatNumber(summary?.reach.clicks ?? 0), label: 'Clicks' },
                { value: formatCurrency(summary?.reach.revenue ?? 0, { compact: true }), label: 'Revenue' },
                { value: formatCurrency(summary?.spent ?? 0, { compact: true }), label: 'Spent' },
              ]
        }
      />
      <SegmentTabs variant="underline" items={TABS} value={tab} onChange={setTab} style={styles.tabs} />
      <SearchBar iconRight placeholder="Search boosted events" value={query} onChangeText={setQuery} containerStyle={styles.search} />

      {rows.length === 0 ? (
        <EmptyState
          icon="flash-outline"
          title={remote.enabled && remote.loading ? 'Loading boosts…' : `No ${TABS.find((t) => t.key === tab)?.label.toLowerCase()} boosts`}
          message={remote.error ?? 'Boost an event to get paid discovery priority.'}
        />
      ) : (
        rows.map(({ boost, event }) =>
          event ? (
            <View key={boost.id}>
              <EventCard event={event} favoritable={false} onPress={() => router.push(`/organizer/event/${event.id}`)} />
              {boost.remote ? (
                <View style={styles.meta}>
                  <AppText variant="caption" secondary style={styles.flex}>
                    {boostStatusLabel(boost.remote.rawStatus)} · {boost.duration} · {formatCurrency(boost.budget, { decimals: 2 })}
                    {boost.remote.startAt ? ` · from ${formatShortDate(new Date(boost.remote.startAt))}` : ''}
                    {boost.remote.performance ? `\n${reachLine(boost.remote.performance)}` : ''}
                    {boost.remote.reviewNote ? `\n${boost.remote.reviewNote}` : ''}
                  </AppText>
                  {boost.remote.cancellable ? (
                    <Pressable onPress={() => setCancelling(boost)} hitSlop={8} accessibilityRole="button">
                      <AppText variant="captionMedium" color={colors.danger}>
                        Cancel
                      </AppText>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null,
        )
      )}

      <ConfirmDialog
        visible={!!cancelling}
        onClose={() => setCancelling(null)}
        title="Cancel this boost?"
        message="It hasn't started yet, so the full amount goes back to where it was paid from."
        confirmLabel="Cancel boost"
        confirmVariant="danger"
        onConfirm={() => {
          const b = cancelling;
          if (!b) return;
          cancelBoostRemote(b.id).then(
            () => toast('Boost cancelled', 'success'),
            (e) => toast(errorMessage(e, 'Could not cancel the boost'), 'error'),
          );
        }}
      />
    </Screen>
  );
}

const reachLine = (p: BoostReach) =>
  `${formatNumber(p.impressions)} impressions · ${formatNumber(p.clicks)} clicks · ${formatNumber(p.orders)} orders · ${formatCurrency(p.revenue, { decimals: 2 })} revenue`;

const styles = StyleSheet.create({
  stats: { marginBottom: 16 },
  tabs: { marginBottom: 16 },
  search: { marginBottom: 16 },
  flex: { flex: 1 },
  meta: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: -6, marginBottom: 16, paddingHorizontal: 4 },
});

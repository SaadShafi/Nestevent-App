import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { SMS_REVIEW_REASON, smsActionRemote, smsStatusLabel, syncSmsBlasts, type OrgSmsBlast, type OrgSmsStatus } from '@/api/ext/organizerBusiness';
import { AppText, BottomSheet, Button, EmptyState, Header, Screen, SearchBar, SegmentTabs, useToast } from '@/components/ui';
import { formatCurrency } from '@/lib/format';
import { formatNumericDate } from '@/lib/format';
import { useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { StatsRow } from '../../components/StatsRow';
import { formatNumber } from '../../utils';
import { SmsCard } from '../components/SmsCard';
import { useRemoteSync } from '../useRemoteList';

type Status = OrgSmsStatus;
const TABS: { key: Status; label: string }[] = [
  // API mode adds the "Pending" tab (campaigns waiting for review).
  ...(API_ENABLED ? [{ key: 'pending' as const, label: 'Pending' }] : []),
  { key: 'active', label: 'Active' },
  { key: 'completed', label: 'Completed' },
  { key: 'rejected', label: 'Rejected' },
];

/** SMS Blast list with delivery stats and status tabs. */
export function SmsBlastScreen() {
  const router = useRouter();
  const toast = useToast();
  const blasts = useOrganizerStore((s) => s.smsBlasts);
  const [tab, setTab] = useState<Status>('active');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const open = useMemo(() => blasts.find((b) => b.id === openId) ?? null, [blasts, openId]);
  const setOpen = (b: OrgSmsBlast | null) => setOpenId(b?.id ?? null);
  const [acting, setActing] = useState<'cancel' | 'send' | null>(null);
  const remote = useRemoteSync(syncSmsBlasts, [], 'Could not load SMS campaigns');

  const act = async (b: OrgSmsBlast, action: 'cancel' | 'send') => {
    setActing(action);
    try {
      const next = await smsActionRemote(b.id, action);
      toast(action === 'cancel' ? 'Campaign cancelled' : `Campaign ${smsStatusLabel(next.remote!.rawStatus).toLowerCase()}`, 'success');
    } catch (e) {
      toast(errorMessage(e, 'Could not update the campaign'), 'error');
    } finally {
      setActing(null);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return blasts.filter((b) => b.status === tab && (!q || b.title.toLowerCase().includes(q) || b.message.toLowerCase().includes(q)));
  }, [blasts, tab, query]);

  const stats = useMemo(() => {
    // API: real delivery counts summed over the campaigns.
    if (API_ENABLED) {
      return blasts.reduce(
        (t, b) => {
          const c = b.remote?.counts;
          return c ? { sent: t.sent + c.sent, delivered: t.delivered + c.delivered, failed: t.failed + c.failed, pending: t.pending + c.pending } : t;
        },
        { sent: 0, delivered: 0, failed: 0, pending: 0 },
      );
    }
    const sent = blasts.filter((b) => b.status !== 'rejected').reduce((n, b) => n + b.recipients, 0);
    const pending = blasts.filter((b) => b.status === 'active').reduce((n, b) => n + b.recipients, 0);
    const failed = Math.round(sent * 0.012);
    return { sent, delivered: Math.max(0, sent - failed - Math.min(pending, 11)), failed, pending: Math.min(pending, 11) };
  }, [blasts]);

  return (
    <Screen scroll footer={<Button title="New SMS Blast" variant="white" onPress={() => router.push('/organizer/marketing/sms/audience')} />}>
      <Header title="SMS Blast" />
      <StatsRow
        style={styles.stats}
        items={[
          { value: formatNumber(stats.sent), label: 'Sent' },
          { value: formatNumber(stats.delivered), label: 'Delivered' },
          { value: formatNumber(stats.failed), label: 'Failed' },
          { value: formatNumber(stats.pending), label: 'Pending' },
        ]}
      />
      <SegmentTabs variant="underline" items={TABS} value={tab} onChange={setTab} style={styles.tabs} />
      <SearchBar iconRight placeholder="Search SMS blasts" value={query} onChangeText={setQuery} containerStyle={styles.search} />

      {filtered.length === 0 ? (
        <EmptyState
          icon="mail-outline"
          title={remote.enabled && remote.loading ? 'Loading campaigns…' : `No ${tab} blasts`}
          message={remote.error ?? 'Send a new SMS blast to your attendees.'}
        />
      ) : (
        filtered.map((b) => (
          <SmsCard key={b.id} blast={{ ...b, statusLabel: b.remote ? smsStatusLabel(b.remote.rawStatus) : undefined }} onPress={() => setOpen(b)} />
        ))
      )}

      <BottomSheet visible={!!open} onClose={() => setOpen(null)} title="SMS Blast" scroll>
        {open ? (
          <View style={styles.sheet}>
            <AppText variant="h3">{open.title}</AppText>
            <AppText variant="caption" secondary>
              Sent: {formatNumericDate(open.sentAt)} · {formatNumber(open.recipients)} recipients
            </AppText>
            <View style={styles.message}>
              <AppText>{open.message}</AppText>
            </View>
            <View style={styles.metaRow}>
              <Meta label="Audience" value={open.audience} />
              <Meta label="Scope" value={open.scope} />
            </View>
            <Meta label="Consent" value={open.consentFilter} />
            {open.remote ? (
              <>
                <View style={styles.metaRow}>
                  <Meta label="Status" value={smsStatusLabel(open.remote.rawStatus)} />
                  <Meta
                    label={open.remote.actualCost != null ? 'Cost' : 'Estimated cost'}
                    value={formatCurrency(open.remote.actualCost ?? open.remote.estimatedCost, { decimals: 2 })}
                  />
                </View>
                <View style={styles.metaRow}>
                  <Meta label="Delivered" value={formatNumber(open.remote.counts.delivered)} />
                  <Meta label="Failed" value={formatNumber(open.remote.counts.failed)} />
                  <Meta label="Pending" value={formatNumber(open.remote.counts.pending)} />
                </View>
                {open.remote.reviewReasons.length ? (
                  <Meta label="Review" value={open.remote.reviewReasons.map((r) => SMS_REVIEW_REASON[r] ?? r).join(' · ')} />
                ) : null}
                {open.remote.reviewNote ? <Meta label="Moderator note" value={open.remote.reviewNote} /> : null}
                {open.remote.sendable ? (
                  <Button title="Send now" variant="primary" loading={acting === 'send'} onPress={() => void act(open, 'send')} style={styles.close} />
                ) : null}
                {open.remote.cancellable ? (
                  <Button title="Cancel campaign" variant="surface" loading={acting === 'cancel'} onPress={() => void act(open, 'cancel')} />
                ) : null}
              </>
            ) : null}
            <Button title="Close" variant="white" onPress={() => setOpen(null)} style={styles.close} />
          </View>
        ) : null}
      </BottomSheet>
    </Screen>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.meta}>
      <AppText variant="caption" muted>
        {label}
      </AppText>
      <AppText variant="label">{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  stats: { marginBottom: 16 },
  tabs: { marginBottom: 16 },
  search: { marginBottom: 16 },
  sheet: { gap: 12 },
  message: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14 },
  metaRow: { flexDirection: 'row', gap: 12 },
  meta: { flex: 1, gap: 2 },
  close: { marginTop: 8 },
});

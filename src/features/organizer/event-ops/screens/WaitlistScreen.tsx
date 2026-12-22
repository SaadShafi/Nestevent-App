import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage, waitlistApi } from '@/api';
import { isRemote } from '@/api/ext/organizerEvents';
import type { WaitlistEntryDto } from '@/api/types';
import { AppText, Avatar, Button, EmptyState, Header, Screen, useToast } from '@/components/ui';
import { useEvent } from '@/hooks/useEvent';
import { formatEventDate } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

import { StatusPill } from '../components/StatusPill';

const PAGE_SIZE = 20;

const STATUS: Record<string, { label: string; tone: 'success' | 'danger' | 'neutral' | 'primary' }> = {
  waiting: { label: 'Waiting', tone: 'neutral' },
  offered: { label: 'Offered', tone: 'primary' },
  converted: { label: 'Booked', tone: 'success' },
  left: { label: 'Left', tone: 'danger' },
  expired: { label: 'Expired', tone: 'danger' },
};

/**
 * Organizer Waitlist — FIFO entries for this event (GET /events/:id/waitlist) with an "Offer" action
 * (POST /events/:id/waitlist/:entryId/offer reserves a place for the guest). Mock mode: empty state.
 */
export function WaitlistScreen() {
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const remote = isRemote(id);
  const [entries, setEntries] = useState<WaitlistEntryDto[]>([]);
  const [loading, setLoading] = useState(remote);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string>();
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [offering, setOffering] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!isRemote(id)) return;
    setLoading(true);
    try {
      const res = await waitlistApi.list(id, { page: 1, limit: PAGE_SIZE });
      setEntries(res.data);
      setPage(1);
      setHasMore(res.pagination.page < res.pagination.totalPages);
      setError(undefined);
    } catch (e) {
      setError(errorMessage(e, 'Could not load the waitlist'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const loadMore = async () => {
    if (!isRemote(id) || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const res = await waitlistApi.list(id, { page: next, limit: PAGE_SIZE });
      setEntries((list) => {
        const seen = new Set(list.map((e) => e.id));
        return [...list, ...res.data.filter((e) => !seen.has(e.id))];
      });
      setPage(next);
      setHasMore(res.pagination.page < res.pagination.totalPages);
    } catch (e) {
      toast(errorMessage(e, 'Could not load more entries'), 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  const offer = async (entry: WaitlistEntryDto) => {
    if (!isRemote(id)) return;
    setOffering(entry.id);
    try {
      const updated = await waitlistApi.offer(id, entry.id);
      setEntries((list) => list.map((e) => (e.id === entry.id ? { ...e, ...updated, user: updated.user ?? e.user } : e)));
      haptic.success();
      toast(`Spot offered to ${entry.user?.name ?? 'the guest'}`, 'success');
    } catch (e) {
      haptic.error();
      toast(errorMessage(e, 'Could not offer a spot'), 'error');
    } finally {
      setOffering(null);
    }
  };

  const typeName = (ticketTypeId?: string) => (ticketTypeId ? event?.ticketTypes.find((t) => t.id === ticketTypeId)?.name : undefined);

  return (
    <Screen scroll>
      <Header title="Waitlist" />

      {!API_ENABLED || !remote ? (
        <EmptyState
          icon="hourglass-outline"
          title="No one on the waitlist"
          message={API_ENABLED ? 'Save the event first — guests can join the waitlist once it is published.' : 'Guests who join the waitlist will show up here.'}
        />
      ) : loading && entries.length === 0 ? (
        <ActivityIndicator color={colors.primary} style={styles.loader} />
      ) : error && entries.length === 0 ? (
        <View>
          <EmptyState icon="cloud-offline-outline" title="Couldn't load the waitlist" message={error} />
          <Button title="Try again" variant="surface" onPress={() => void reload()} />
        </View>
      ) : entries.length === 0 ? (
        <EmptyState icon="hourglass-outline" title="No one on the waitlist" message="Guests who join the waitlist will show up here." />
      ) : (
        entries.map((e) => {
          const status = STATUS[e.status] ?? { label: e.status, tone: 'neutral' as const };
          const tt = typeName(e.ticketTypeId);
          return (
            <View key={e.id} style={styles.row}>
              <Avatar uri={e.user?.avatar} size={44} />
              <View style={styles.flex}>
                <AppText variant="title" numberOfLines={1}>
                  #{e.position} · {e.user?.name ?? 'Guest'}
                </AppText>
                <AppText variant="caption" secondary numberOfLines={1}>
                  {e.qty} {e.qty === 1 ? 'spot' : 'spots'}
                  {tt ? ` · ${tt}` : ''} · Joined {formatEventDate(e.createdAt)}
                </AppText>
                {e.status === 'offered' && e.offerExpiresAt ? (
                  <AppText variant="caption" secondary>
                    Offer expires {formatEventDate(e.offerExpiresAt)}
                  </AppText>
                ) : null}
              </View>
              {e.status === 'waiting' ? (
                <Button
                  title="Offer"
                  variant="white"
                  size="sm"
                  fullWidth={false}
                  loading={offering === e.id}
                  disabled={!!offering}
                  onPress={() => void offer(e)}
                />
              ) : (
                <StatusPill label={status.label} tone={status.tone} />
              )}
            </View>
          );
        })
      )}

      {remote && hasMore ? (
        <Button title="Load more" variant="surface" loading={loadingMore} onPress={() => void loadMore()} style={styles.more} />
      ) : null}
    </Screen>
  );
}

export default WaitlistScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loader: { marginTop: 48 },
  more: { marginTop: 4, marginBottom: 12 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 12,
    marginBottom: 10,
  },
});

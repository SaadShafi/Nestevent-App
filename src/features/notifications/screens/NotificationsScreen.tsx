import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { notificationTarget } from '@/api/ext/guest';
import { AppText, BottomSheet, Button, EmptyState, Header, Icon, Screen, useToast } from '@/components/ui';
import { timeAgo } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useAuthStore, useChatStore, useEventsStore, useOrganizerStore, type AppNotification } from '@/store';
import { colors, radius } from '@/theme';

type Sort = 'Latest' | 'Oldest';

export function NotificationsScreen() {
  const router = useRouter();
  const toast = useToast();
  const isOrganizer = useAuthStore((s) => s.role) === 'organizer';
  const teamInvites = useOrganizerStore((s) => s.teamInvites);
  const organizations = useEventsStore((s) => s.organizations);
  // Pending team invitations (organizer app) sit above the regular list until answered.
  const pendingInvites = useMemo(() => (isOrganizer ? teamInvites.filter((i) => i.status === 'pending') : []), [isOrganizer, teamInvites]);
  const notifications = useChatStore((s) => s.notifications);
  const markAllNotificationsRead = useChatStore((s) => s.markAllNotificationsRead);
  const markNotificationRead = useChatStore((s) => s.markNotificationRead);
  const [sort, setSort] = useState<Sort>('Latest');
  const [sheet, setSheet] = useState(false);
  const loadNotifications = useChatStore((s) => s.loadNotifications);
  // API mode: GET /notifications (cursor) state.
  const [loading, setLoading] = useState(API_ENABLED && notifications.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (pull = false) => {
      if (!API_ENABLED) return;
      if (pull) setRefreshing(true);
      try {
        setHasMore(await loadNotifications());
        setError(null);
      } catch (e) {
        setError(errorMessage(e, 'Could not load notifications'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [loadNotifications],
  );
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const loadMore = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      setHasMore(await loadNotifications(true));
    } catch (e) {
      toast(errorMessage(e, 'Could not load more notifications'), 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  /** Mark read, then open what the notification is about (`data.type` + ids in `data`). */
  const open = (n: AppNotification) => {
    if (!n.read) {
      haptic.selection();
      markNotificationRead(n.id);
    }
    if (!API_ENABLED) return;
    const target = notificationTarget(n, isOrganizer ? 'organizer' : 'guest');
    if (!target) return;
    if ('url' in target) void Linking.openURL(target.url).catch(() => toast('Could not open the link', 'error'));
    else router.push(target as never);
  };

  const sorted = useMemo(() => {
    const list = [...notifications].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
    return sort === 'Latest' ? list : list.reverse();
  }, [notifications, sort]);

  const unread = notifications.some((n) => !n.read);

  return (
    <Screen
      scroll
      scrollProps={API_ENABLED ? { refreshControl: <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary} /> } : undefined}>
      <Header title="Notifications" />
      <View style={styles.panel}>
        <View style={styles.toolbar}>
          <Pressable
            onPress={() => {
              haptic.light();
              setSheet(true);
            }}
            style={styles.sortPill}>
            <AppText variant="captionMedium">{sort}</AppText>
            <Icon name="chevron-down" size={14} color={colors.white} />
          </Pressable>
          <Pressable
            onPress={() => {
              haptic.selection();
              markAllNotificationsRead();
            }}
            disabled={!unread}
            hitSlop={8}>
            <AppText variant="caption" color={unread ? colors.text : colors.textMuted}>
              Mark all as read
            </AppText>
          </Pressable>
        </View>

        {pendingInvites.map((inv) => (
          <Pressable
            key={inv.id}
            onPress={() => {
              haptic.selection();
              router.push({ pathname: '/organizer/team/invitation', params: { id: inv.id } });
            }}
            accessibilityRole="button"
            style={({ pressed }) => [styles.card, styles.unread, pressed && styles.pressed]}>
            <View style={styles.titleRow}>
              <View style={styles.dot} />
              <AppText variant="title" color={colors.black} numberOfLines={1} style={styles.title}>
                Team Invitation
              </AppText>
              <AppText variant="caption" color="rgba(0,0,0,0.75)">
                {timeAgo(inv.at)}
              </AppText>
            </View>
            <AppText variant="caption" color="rgba(0,0,0,0.75)" style={styles.body}>
              {inv.inviterName} invited you to join {organizations.find((o) => o.id === inv.organizationId)?.name ?? 'their team'} as a {inv.role}. Tap to respond.
            </AppText>
          </Pressable>
        ))}

        {loading ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : error && sorted.length === 0 ? (
          <View style={styles.center}>
            <EmptyState icon="cloud-offline-outline" title="Couldn't load notifications" message={error} />
            <Button title="Try Again" variant="white" fullWidth={false} onPress={() => void load()} />
          </View>
        ) : sorted.length === 0 && pendingInvites.length === 0 ? (
          <EmptyState icon="notifications-off-outline" title="No notifications" message="You're all caught up." />
        ) : (
          sorted.map((n) => {
            const fg = n.read ? colors.text : colors.black;
            const fgSoft = n.read ? colors.textSecondary : 'rgba(0,0,0,0.75)';
            return (
              <Pressable
                key={n.id}
                onPress={() => open(n)}
                style={({ pressed }) => [styles.card, !n.read && styles.unread, pressed && styles.pressed]}>
                <View style={styles.titleRow}>
                  {!n.read ? <View style={styles.dot} /> : null}
                  <AppText variant="title" color={fg} numberOfLines={1} style={styles.title}>
                    {n.title}
                  </AppText>
                  <AppText variant="caption" color={fgSoft}>
                    {timeAgo(n.at)}
                  </AppText>
                </View>
                <AppText variant="caption" color={fgSoft} style={styles.body}>
                  {n.body}
                </AppText>
              </Pressable>
            );
          })
        )}
        {API_ENABLED && hasMore && sorted.length > 0 ? (
          <Button title="Load more" variant="surface" size="sm" loading={loadingMore} onPress={() => void loadMore()} style={styles.more} />
        ) : null}
      </View>

      <BottomSheet visible={sheet} onClose={() => setSheet(false)} title="Sort by">
        {(['Latest', 'Oldest'] as Sort[]).map((s) => (
          <Pressable
            key={s}
            onPress={() => {
              haptic.selection();
              setSort(s);
              setSheet(false);
            }}
            style={[styles.sortRow, sort === s && styles.sortActive]}>
            <AppText variant="title" style={styles.flex}>
              {s}
            </AppText>
            {sort === s ? <Icon name="checkmark-circle" size={20} color={colors.primary} /> : null}
          </Pressable>
        ))}
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { marginVertical: 40 },
  center: { alignItems: 'center', paddingBottom: 24 },
  more: { marginTop: 4, marginBottom: 8 },
  panel: { backgroundColor: colors.bgElevated, borderRadius: radius.xl, padding: 8, paddingTop: 12 },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, marginBottom: 12 },
  sortPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    height: 28,
    borderRadius: radius.pill,
  },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, marginBottom: 8 },
  unread: { backgroundColor: colors.primary },
  pressed: { opacity: 0.85 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.black },
  title: { flex: 1 },
  body: { marginTop: 6, lineHeight: 17 },
  sortRow: { flexDirection: 'row', alignItems: 'center', padding: 16, borderRadius: 16, marginBottom: 8, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: 'transparent' },
  sortActive: { borderColor: colors.primary },
});

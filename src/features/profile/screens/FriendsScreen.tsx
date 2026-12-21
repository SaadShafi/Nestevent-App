import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { AppText, Button, EmptyState, Header, Screen, SegmentTabs, useToast } from '@/components/ui';
import { getUser, useFriends, useUser } from '@/features/social/api';
import { formatCompact } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useSocialStore } from '@/store';
import { colors } from '@/theme';

import { FriendRow } from '../components/FriendRow';

type Tab = 'followers' | 'following' | 'requests';

const TABS: { key: Tab; label: string }[] = [
  { key: 'followers', label: 'Followers' },
  { key: 'following', label: 'Following' },
  { key: 'requests', label: 'Follow Requests' },
];

const isTab = (v: unknown): v is Tab => v === 'followers' || v === 'following' || v === 'requests';

/** Friends List: Followers / Following / Follow Requests. */
export function FriendsScreen() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const toast = useToast();

  const following = useSocialStore((s) => s.following);
  const toggleFollow = useSocialStore((s) => s.toggleFollow);
  const removeFollower = useSocialStore((s) => s.removeFollower);
  const acceptRequest = useSocialStore((s) => s.acceptRequest);
  const declineRequest = useSocialStore((s) => s.declineRequest);

  const [tab, setTab] = useState<Tab>(isTab(params.tab) ? params.tab : 'followers');
  useEffect(() => {
    if (isTab(params.tab)) setTab(params.tab);
  }, [params.tab]);

  const friends = useFriends(tab);
  const ids = friends.ids;
  const count = friends.total;
  const heading = tab === 'followers' ? 'All Followers' : tab === 'following' ? 'All Followings' : 'Follow Requests';

  const fail = (e: unknown) => {
    haptic.error();
    toast(errorMessage(e), 'error');
  };
  const onRemove = (id: string) => {
    haptic.medium();
    removeFollower(id).then(() => toast(`${getUser(id).displayName} removed`, 'info'), fail);
  };
  const onFollow = (id: string) => {
    haptic.selection();
    toggleFollow(id).catch(fail);
  };
  const onUnfollow = onFollow;
  const onAccept = (id: string) => {
    acceptRequest(id).then(() => {
      haptic.success();
      toast(`You accepted ${getUser(id).displayName}`, 'success');
    }, fail);
  };
  const onDecline = (id: string) => {
    haptic.selection();
    declineRequest(id).catch(fail);
  };

  return (
    <Screen scroll>
      <Header title="Friends List" />
      <SegmentTabs items={TABS} value={tab} onChange={setTab} variant="pill" scrollable style={styles.tabs} />

      <View style={styles.summary}>
        <AppText variant="h1" style={styles.bigNumber}>
          {formatCompact(count)}
        </AppText>
        <AppText variant="h3">{heading}</AppText>
      </View>

      {ids.length === 0 && API_ENABLED && friends.loading ? (
        <ActivityIndicator color={colors.primary} style={styles.spinner} />
      ) : ids.length === 0 && API_ENABLED && friends.error ? (
        <>
          <EmptyState icon="cloud-offline-outline" title="Couldn't load this list" message={friends.error} />
          <AppText variant="label" color={colors.primary} center onPress={() => void friends.refresh()}>
            Try again
          </AppText>
        </>
      ) : ids.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title={tab === 'requests' ? 'No pending requests' : tab === 'followers' ? 'No followers yet' : 'Not following anyone'}
          message={tab === 'requests' ? 'New follow requests will show up here.' : 'Discover people from the Search tab.'}
        />
      ) : (
        ids.map((id) => {
          if (tab === 'followers') {
            const followBack = !following.includes(id);
            return (
              <Friend
                key={id}
                id={id}
                inlineAction={followBack ? { label: 'Follow', onPress: () => onFollow(id) } : undefined}
                right={<Button title="Remove" variant="white" size="sm" fullWidth={false} onPress={() => onRemove(id)} />}
              />
            );
          }
          if (tab === 'following') {
            return (
              <Friend
                key={id}
                id={id}
                right={<Button title="Following" variant="surface" size="sm" fullWidth={false} onPress={() => onUnfollow(id)} />}
              />
            );
          }
          return (
            <Friend
              key={id}
              id={id}
              right={
                <>
                  <Button title="Decline" variant="danger" size="sm" fullWidth={false} onPress={() => onDecline(id)} />
                  <Button title="Accept" variant="success" size="sm" fullWidth={false} onPress={() => onAccept(id)} />
                </>
              }
            />
          );
        })
      )}
      {API_ENABLED && ids.length > 0 && (friends.hasMore || friends.loading) ? (
        <Pressable onPress={() => void friends.loadMore()} disabled={friends.loading} style={styles.more} accessibilityRole="button">
          {friends.loading ? <ActivityIndicator color={colors.textSecondary} /> : <AppText variant="captionMedium">Load more</AppText>}
        </Pressable>
      ) : null}
    </Screen>
  );
}

/** FriendRow for a user id (cached API user or mock directory). */
function Friend({ id, ...rest }: { id: string } & Omit<Parameters<typeof FriendRow>[0], 'user'>) {
  return <FriendRow user={useUser(id)} {...rest} />;
}

const styles = StyleSheet.create({
  spinner: { marginTop: 32 },
  more: { alignItems: 'center', paddingVertical: 16 },
  tabs: { paddingVertical: 4 },
  summary: { marginTop: 16, marginBottom: 4, gap: 2 },
  bigNumber: { fontSize: 34, lineHeight: 40 },
});

export default FriendsScreen;

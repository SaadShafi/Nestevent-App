import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppText, EmptyState } from '@/components/ui';
import { useUserPosts } from '@/features/social/api';
import { colors } from '@/theme';

import { PostGrid } from './PostGrid';

type Props = {
  userId: string;
  emptyTitle?: string;
  emptyMessage?: string;
  /** Shown instead of the empty state when the server refuses the list (private account). */
  privateMessage?: string;
};

/** API mode: a user's posts (GET /users/:id/posts) with loading / empty / error states and "Load more". */
export function RemotePostGrid({ userId, emptyTitle = 'No posts yet', emptyMessage, privateMessage }: Props) {
  const { data, loading, error, errorCode, refresh, loadMore, hasMore } = useUserPosts(userId);

  if (!data.length) {
    if (loading) return <ActivityIndicator color={colors.primary} style={styles.spinner} />;
    if (error) {
      if (privateMessage && (errorCode === 'FORBIDDEN' || errorCode === 'PRIVATE_ACCOUNT' || errorCode === 'NOT_FOLLOWING')) {
        return <EmptyState icon="lock-closed-outline" title="This account is private" message={privateMessage} />;
      }
      return (
        <View>
          <EmptyState icon="cloud-offline-outline" title="Couldn't load posts" message={error} />
          <AppText variant="label" color={colors.primary} center onPress={() => void refresh()}>
            Try again
          </AppText>
        </View>
      );
    }
    return <EmptyState icon="images-outline" title={emptyTitle} message={emptyMessage} />;
  }

  return (
    <View>
      <PostGrid posts={data} />
      {hasMore || loading ? (
        <Pressable onPress={() => void loadMore()} disabled={loading} style={styles.more} accessibilityRole="button">
          {loading ? <ActivityIndicator color={colors.textSecondary} /> : <AppText variant="captionMedium">Load more</AppText>}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  spinner: { marginTop: 32 },
  more: { alignItems: 'center', paddingVertical: 16 },
});

import { ActivityIndicator, Pressable, RefreshControl, StyleSheet, View } from 'react-native';

import { API_ENABLED } from '@/api';
import { AppText, EmptyState, Header, Screen } from '@/components/ui';
import { useSavedPosts } from '@/features/social/api';
import { colors } from '@/theme';

import { PostGrid } from '../components/PostGrid';

/** R1: posts I saved. API: GET /posts/saved (paged); mock: posts with `savedByMe`. Tapping a tile opens the post. */
export function SavedPostsScreen() {
  const { data, loading, refreshing, error, refresh, loadMore, hasMore } = useSavedPosts();

  let body;
  if (!data.length) {
    if (loading) body = <ActivityIndicator color={colors.primary} style={styles.spinner} />;
    else if (error) {
      body = (
        <View>
          <EmptyState icon="cloud-offline-outline" title="Couldn't load saved posts" message={error} />
          <AppText variant="label" color={colors.primary} center onPress={() => void refresh()}>
            Try again
          </AppText>
        </View>
      );
    } else body = <EmptyState icon="bookmark-outline" title="No saved posts" message="Posts you save will show up here." />;
  } else {
    body = (
      <View>
        <PostGrid posts={data} />
        {API_ENABLED && (hasMore || loading) ? (
          <Pressable onPress={() => void loadMore()} disabled={loading} style={styles.more} accessibilityRole="button">
            {loading ? <ActivityIndicator color={colors.textSecondary} /> : <AppText variant="captionMedium">Load more</AppText>}
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <Screen
      scroll
      scrollProps={
        API_ENABLED
          ? { refreshControl: <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.primary} /> }
          : undefined
      }>
      <Header title="Saved Posts" />
      {body}
    </Screen>
  );
}

const styles = StyleSheet.create({
  spinner: { marginTop: 32 },
  more: { alignItems: 'center', paddingVertical: 16 },
});

export default SavedPostsScreen;

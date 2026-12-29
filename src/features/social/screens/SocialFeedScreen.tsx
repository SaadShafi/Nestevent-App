import { useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent, type ViewToken } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TabHeader, useAppDrawer } from '@/components/navigation/AppDrawer';
import { inboxPath } from '@/features/chat/utils';
import { API_ENABLED } from '@/api';
import { AppText, EmptyState, IconButton, SegmentTabs } from '@/components/ui';
import type { Post } from '@/data/types';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { useAuthStore } from '@/store';
import { colors, layout } from '@/theme';

import { useFeed, useMyFollowingSync } from '../api';
import { CommentsSheet } from '../components/CommentsSheet';
import { FeedItem } from '../components/FeedItem';
import { ReportSheet } from '../components/ReportSheet';

type Tab = 'forYou' | 'following';
const TABS: { key: Tab; label: string }[] = [
  { key: 'forYou', label: 'For You' },
  { key: 'following', label: 'Following' },
];

const GLASS = 'rgba(0,0,0,0.35)';

/** Full-screen vertical paged social feed (For You / Following). Shared by guest + organizer tab groups. */
export function SocialFeedScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const { openDrawer, drawer } = useAppDrawer();
  const requireAuth = useRequireAuth();
  const focused = useIsFocused();
  const [visibleId, setVisibleId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('forYou');
  const [containerHeight, setContainerHeight] = useState(0);
  const [commentsFor, setCommentsFor] = useState<string | null>(null);
  const [reportFor, setReportFor] = useState<Post | null>(null);

  const itemHeight = containerHeight || windowHeight;
  const bottomPadding = layout.tabBarHeight + layout.tabBarBottomOffset + insets.bottom + 12;

  const feed = useFeed(tab);
  const data = feed.data;
  useMyFollowingSync();

  // Only the post filling the screen plays its video.
  const viewability = useRef({ itemVisiblePercentThreshold: 60 }).current;
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken<Post>[] }) => {
    const first = viewableItems.find((v) => v.isViewable);
    if (first) setVisibleId(first.item.id);
  }).current;
  const activeId = visibleId ?? data[0]?.id ?? null;
  const controlsTop = insets.top + 100;

  const onLayout = (e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    if (h && h !== containerHeight) setContainerHeight(h);
  };

  const openSearch = () => {
    const role = useAuthStore.getState().role;
    router.push(role === 'organizer' ? '/(organizer)/(tabs)/search' : '/(guest)/(tabs)/search');
  };

  /** The Create sheet (Post / Verified event post / Create Event); browsing without an account goes to login first. */
  const createPost = () => requireAuth(() => router.push('/create-post'));

  const renderItem = useCallback(
    ({ item }: { item: Post }) => (
      <FeedItem
        post={item}
        height={itemHeight}
        bottomPadding={bottomPadding}
        onOpenComments={(p) => setCommentsFor(p.id)}
        onReport={setReportFor}
        active={focused && item.id === activeId}
        controlsTop={controlsTop}
      />
    ),
    [itemHeight, bottomPadding, focused, activeId, controlsTop],
  );

  return (
    <View style={styles.root} onLayout={onLayout}>
      <StatusBar style="light" />
      {data.length === 0 ? (
        <View style={[styles.empty, { paddingTop: insets.top + 140 }]}>
          {API_ENABLED && feed.loading ? (
            <ActivityIndicator color={colors.primary} style={styles.spinner} />
          ) : API_ENABLED && feed.error ? (
            <>
              <EmptyState icon="cloud-offline-outline" title="Couldn't load the feed" message={feed.error} />
              <AppText variant="label" color={colors.primary} center onPress={() => void feed.refresh()} style={styles.retry}>
                Try again
              </AppText>
            </>
          ) : tab === 'forYou' && API_ENABLED ? (
            <EmptyState icon="images-outline" title="No posts yet" message="Posts from the community will show up here." />
          ) : (
            <EmptyState icon="people-outline" title="Follow people to see their posts" message="Posts from people you follow will show up here." />
          )}
        </View>
      ) : (
        <FlatList
          key={`${tab}-${itemHeight}`}
          data={data}
          keyExtractor={(p) => p.id}
          renderItem={renderItem}
          pagingEnabled
          snapToInterval={itemHeight}
          snapToAlignment="start"
          decelerationRate="fast"
          disableIntervalMomentum
          showsVerticalScrollIndicator={false}
          getItemLayout={(_, i) => ({ length: itemHeight, offset: itemHeight * i, index: i })}
          windowSize={3}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          removeClippedSubviews
          extraData={activeId}
          viewabilityConfig={viewability}
          onViewableItemsChanged={onViewableItemsChanged}
          onEndReached={API_ENABLED ? () => void feed.loadMore() : undefined}
          onEndReachedThreshold={2}
          refreshControl={
            API_ENABLED ? (
              <RefreshControl refreshing={feed.refreshing} onRefresh={() => void feed.refresh()} tintColor={colors.white} progressViewOffset={insets.top + 100} />
            ) : undefined
          }
        />
      )}

      <View pointerEvents="box-none" style={[styles.overlay, { paddingTop: insets.top + 4 }]}>
        <TabHeader
          onMenu={openDrawer}
          right={
            <>
              {/* Create Post entry on the Social screen for everyone (guests used to only have the tab bar's +). */}
              <IconButton
                name="add"
                backgroundColor={colors.primary}
                borderColor="rgba(255,255,255,0.2)"
                onPress={createPost}
                accessibilityLabel="Create post"
              />
              <IconButton name="search-outline" backgroundColor={GLASS} borderColor="rgba(255,255,255,0.2)" onPress={openSearch} accessibilityLabel="Search" />
              <IconButton
                name="chatbubble-ellipses-outline"
                backgroundColor={GLASS}
                borderColor="rgba(255,255,255,0.2)"
                onPress={() => router.navigate(inboxPath() as never)}
                accessibilityLabel="Messages"
              />
            </>
          }
        />
        <View style={styles.tabs}>
          <SegmentTabs items={TABS} value={tab} onChange={setTab} />
        </View>
      </View>

      <CommentsSheet postId={commentsFor} visible={!!commentsFor} onClose={() => setCommentsFor(null)} />
      <ReportSheet post={reportFor} visible={!!reportFor} onClose={() => setReportFor(null)} />
      {drawer}
    </View>
  );
}

export default SocialFeedScreen;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.black },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16 },
  tabs: { alignItems: 'center', marginTop: 4 },
  empty: { flex: 1, paddingHorizontal: 16 },
  spinner: { marginTop: 40 },
  retry: { marginTop: 12 },
});

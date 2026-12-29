import { memo, useCallback, useMemo, useState, type ReactElement } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View, type ListRenderItemInfo, type StyleProp, type ViewStyle } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { AppText, Avatar, Icon, useToast } from '@/components/ui';
import type { Comment } from '@/data/types';
import { formatCompact } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useSocialStore } from '@/store';
import { colors } from '@/theme';

import { isTombstoneText, loadReplies, useComments, useUser, type CommentSort } from '../api';
import { shortTimeAgo } from '../utils';
import { useCommentActions } from './CommentActions';

export type { CommentSort };

export const SORT_LABEL: Record<CommentSort, string> = { best: 'Best comments', newest: 'Newest' };

type Props = {
  postId: string;
  sort: CommentSort;
  /** Keep this stable (useCallback): rows are memoized. */
  onReply: (comment: Comment) => void;
  style?: StyleProp<ViewStyle>;
  contentContainerStyle?: StyleProp<ViewStyle>;
};

/** Hook shared by the sheet and full screen: comments of a post, sorted (API: loaded page by page). */
export function useSortedComments(postId: string, sort: CommentSort) {
  return useComments(postId, sort).comments;
}

const visible = (c: Comment) => !isTombstoneText(c.text);

function MoreButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel="Comment options">
      <Icon name="ellipsis-horizontal" size={16} color={colors.textSecondary} />
    </Pressable>
  );
}

const ReplyRow = memo(function ReplyRow({ reply, onMore }: { reply: Comment; onMore: (c: Comment) => void }) {
  const author = useUser(reply.authorId);
  return (
    <Pressable style={styles.reply} onLongPress={() => onMore(reply)} delayLongPress={350}>
      <View style={styles.head}>
        <Avatar uri={author.avatar} size={22} />
        <AppText variant="label">{author.displayName}</AppText>
        <AppText variant="caption" secondary>
          {'  •  '}
          {shortTimeAgo(reply.createdAt)}
        </AppText>
        <View style={styles.flex} />
        <MoreButton onPress={() => onMore(reply)} />
      </View>
      <AppText variant="caption" style={styles.replyText}>
        {reply.text}
      </AppText>
    </Pressable>
  );
});

const CommentCard = memo(function CommentCard({ comment, onReply, onMore }: { comment: Comment; onReply: (c: Comment) => void; onMore: (c: Comment) => void }) {
  const toast = useToast();
  const author = useUser(comment.authorId);
  const toggleCommentLike = useSocialStore((s) => s.toggleCommentLike);
  const replyCount = useSocialStore((s) => s.replyCounts[comment.id]);
  const [expanded, setExpanded] = useState(false);
  const [loadingReplies, setLoadingReplies] = useState(false);
  // Deleted replies vanish completely (no "Deleted" placeholder).
  const replies = useMemo(() => (comment.replies ?? []).filter(visible), [comment.replies]);
  const shown = expanded ? replies : replies.slice(0, 1);
  // API: the server's reply count includes replies not loaded yet.
  const total = API_ENABLED ? Math.max(replyCount ?? 0, replies.length) : replies.length;
  const hidden = Math.max(0, total - shown.length);

  const showMore = async () => {
    if (!API_ENABLED || replies.length >= total) return setExpanded(true);
    setLoadingReplies(true);
    try {
      await loadReplies(comment.postId, comment.id);
      setExpanded(true);
    } catch (e) {
      toast(errorMessage(e, 'Could not load replies'), 'error');
    } finally {
      setLoadingReplies(false);
    }
  };

  return (
    <Pressable style={styles.card} onLongPress={() => onMore(comment)} delayLongPress={350}>
      <View style={styles.head}>
        <Avatar uri={author.avatar} size={26} />
        <AppText variant="label" numberOfLines={1} style={styles.name}>
          {author.displayName}
        </AppText>
        <AppText variant="caption" secondary>
          {'•  '}
          {shortTimeAgo(comment.createdAt)}
        </AppText>
        <View style={styles.flex} />
        <Pressable
          hitSlop={8}
          onPress={() => {
            haptic.selection();
            toggleCommentLike(comment.id).catch((e) => toast(errorMessage(e), 'error'));
          }}
          style={styles.like}
          accessibilityRole="button"
          accessibilityLabel="Like comment">
          <Icon name="heart" size={16} color={comment.likedByMe ? '#FF3040' : colors.white} />
          <AppText variant="caption" secondary>
            {formatCompact(comment.likes)}
          </AppText>
        </Pressable>
        <MoreButton onPress={() => onMore(comment)} />
      </View>
      <AppText variant="caption" style={styles.text}>
        {comment.text}
      </AppText>
      <Pressable onPress={() => onReply(comment)} hitSlop={8} style={styles.replyBtn} accessibilityRole="button">
        <AppText variant="label">Reply</AppText>
      </Pressable>
      {shown.map((r) => (
        <ReplyRow key={r.id} reply={r} onMore={onMore} />
      ))}
      {hidden > 0 ? (
        <Pressable onPress={showMore} disabled={loadingReplies} hitSlop={6} style={styles.more}>
          {loadingReplies ? (
            <ActivityIndicator size="small" color={colors.textSecondary} />
          ) : (
            <AppText variant="captionMedium">View {hidden} more {hidden === 1 ? 'reply' : 'replies'}</AppText>
          )}
        </Pressable>
      ) : null}
    </Pressable>
  );
});

function Separator() {
  return <View style={styles.separator} />;
}

const keyExtractor = (c: Comment) => c.id;

/**
 * Comment cards (with nested replies) sorted by likes or recency, as a virtualized list: only the rows near the
 * viewport are mounted and the next page loads as the user nears the end, so long threads don't freeze the screen.
 * Used by CommentsSheet and CommentsScreen — render it directly, never inside a vertical ScrollView.
 */
export function CommentList({ postId, sort, onReply, style, contentContainerStyle }: Props) {
  const { comments, loading, error, refresh, loadMore, hasMore } = useComments(postId, sort);
  const { open: onMore, element: actionsElement } = useCommentActions();
  const data = useMemo(() => comments.filter(visible), [comments]);
  const canLoadMore = API_ENABLED && hasMore;

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<Comment>) => <CommentCard comment={item} onReply={onReply} onMore={onMore} />,
    [onReply, onMore],
  );

  const onEndReached = useCallback(() => {
    if (canLoadMore && !loading && !error && data.length > 0) void loadMore();
  }, [canLoadMore, loading, error, data.length, loadMore]);

  let empty: ReactElement;
  if (API_ENABLED && loading) {
    empty = (
      <View style={styles.empty}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  } else if (API_ENABLED && error) {
    empty = (
      <Pressable style={styles.empty} onPress={() => void refresh()} accessibilityRole="button">
        <Icon name="cloud-offline-outline" size={28} color={colors.textMuted} />
        <AppText variant="label" secondary center>
          {error}
        </AppText>
        <AppText variant="captionMedium" color={colors.primary}>
          Tap to retry
        </AppText>
      </Pressable>
    );
  } else {
    empty = (
      <View style={styles.empty}>
        <Icon name="chatbubble-ellipses-outline" size={28} color={colors.textMuted} />
        <AppText variant="label" secondary center>
          No comments yet. Be the first!
        </AppText>
      </View>
    );
  }

  const footer =
    data.length > 0 && API_ENABLED && (canLoadMore || loading) ? (
      <Pressable onPress={() => void loadMore()} disabled={loading} hitSlop={6} style={styles.moreComments} accessibilityRole="button">
        {loading ? (
          <ActivityIndicator size="small" color={colors.textSecondary} />
        ) : (
          <AppText variant="captionMedium">{error ? 'Could not load more. Tap to retry' : 'View more comments'}</AppText>
        )}
      </Pressable>
    ) : null;

  return (
    <>
      <FlatList
        data={data}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ItemSeparatorComponent={Separator}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.5}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={9}
        style={style}
        contentContainerStyle={contentContainerStyle}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      />
      {actionsElement}
    </>
  );
}

const styles = StyleSheet.create({
  separator: { height: 10 },
  card: { backgroundColor: colors.surface, borderRadius: 16, padding: 12, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flexShrink: 1 },
  flex: { flex: 1 },
  like: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  text: { color: '#E6E6E6', lineHeight: 18 },
  replyBtn: { alignSelf: 'flex-end' },
  reply: { marginLeft: 8, marginTop: 4, gap: 4 },
  replyText: { color: '#E6E6E6', lineHeight: 18 },
  more: { marginLeft: 8, marginTop: 2 },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 40 },
  moreComments: { alignItems: 'center', paddingVertical: 12 },
});

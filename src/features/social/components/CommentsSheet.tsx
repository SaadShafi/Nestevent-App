import { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '@/api';
import { AppText, BottomSheet, useToast } from '@/components/ui';
import type { Comment } from '@/data/types';
import { formatCompact } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useSocialStore } from '@/store';

import { CommentComposer } from './CommentComposer';
import { CommentList, type CommentSort } from './CommentList';
import { SortMenu, SortTrigger } from './SortMenu';

const SCREEN_H = Dimensions.get('window').height;
const MAX_H = SCREEN_H * 0.75;

type Props = { postId: string | null; visible: boolean; onClose: () => void };

/** Comments as a bottom sheet over the feed / view post (g-viewcomment). */
export function CommentsSheet({ postId, visible, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const post = useSocialStore((s) => s.posts.find((p) => p.id === postId));
  const toast = useToast();
  const addComment = useSocialStore((s) => s.addComment);
  const [sort, setSort] = useState<CommentSort>('best');
  const [sortOpen, setSortOpen] = useState(false);
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (!visible) setReplyTo(null);
  }, [visible]);

  const send = (text: string) => {
    if (!postId) return Promise.resolve();
    const target = replyTo;
    setReplyTo(null);
    return addComment(postId, text, target?.id).then(
      () => haptic.success(),
      (e) => {
        haptic.error();
        toast(errorMessage(e, 'Could not post your comment'), 'error');
        // The composer puts the text back; restore the reply target with it.
        setReplyTo((r) => r ?? target);
        throw e;
      },
    );
  };

  const onReply = useCallback((c: Comment) => {
    setReplyTo(c);
    inputRef.current?.focus();
  }, []);

  return (
    <BottomSheet visible={visible} onClose={onClose} maxHeight={MAX_H} contentStyle={styles.content} style={styles.sheet}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.header}>
          <AppText variant="h3">Comment {post ? formatCompact(post.comments) : ''}</AppText>
          <SortTrigger value={sort} onPress={() => setSortOpen(true)} />
        </View>
        {postId ? (
          <CommentList
            postId={postId}
            sort={sort}
            onReply={onReply}
            style={{ maxHeight: MAX_H - 190 - insets.bottom }}
            contentContainerStyle={styles.list}
          />
        ) : null}
        {/* Keyed by post: a draft typed under one post never shows up under the next one. */}
        <CommentComposer key={postId ?? 'none'} ref={inputRef} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} onSend={send} />
      </KeyboardAvoidingView>
      <SortMenu visible={sortOpen} value={sort} onClose={() => setSortOpen(false)} onChange={setSort} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingBottom: 0 },
  content: { paddingHorizontal: 0, paddingTop: 0 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  list: { paddingHorizontal: 16, paddingBottom: 12 },
});

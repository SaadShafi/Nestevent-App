import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { EmptyState, Header, Screen } from '@/components/ui';
import { useSocialStore } from '@/store';
import { colors } from '@/theme';

import { useCreatePostStore } from '../store/createPost.store';
import { PostDetailsScreen } from './PostDetailsScreen';

/** Edit one of my posts: loads it into the Create Post draft and reuses the Post Details form. */
export function EditPostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const post = useSocialStore((s) => s.posts.find((p) => p.id === id));
  const reset = useCreatePostStore((s) => s.reset);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!post) return;
    reset({
      editingId: post.id,
      media: post.media,
      kinds: Object.fromEntries(post.media.map((uri, i) => [uri, post.mediaKinds?.[i] ?? 'image'])),
      caption: post.caption,
      location: post.location ?? '',
      isPublic: post.isPublic,
      eventId: post.eventId ?? null,
      organizationId: post.organizationId ?? null,
      mode: post.eventId ? 'verified' : 'post',
    });
    setReady(true);
    // Prefill once; later store changes are the user's edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post?.id]);

  // Leaving without saving must not leak the edit into the next Create Post.
  useEffect(() => () => useCreatePostStore.getState().reset(), []);

  if (!post || post.authorId !== 'me') {
    return (
      <Screen>
        <Header title="Edit Post" />
        <EmptyState icon="image-outline" title="Post not found" message="This post may have been removed." />
      </Screen>
    );
  }

  if (!ready) return <View style={styles.blank} />;
  return <PostDetailsScreen />;
}

export default EditPostScreen;

const styles = StyleSheet.create({
  blank: { flex: 1, backgroundColor: colors.bg },
});

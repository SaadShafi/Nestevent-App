import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { EmptyState, Header, Screen } from '@/components/ui';
import { colors } from '@/theme';

import { usePost } from '../api';
import { useCanManagePost } from '../components/SelectOrganization';
import { useCreatePostStore } from '../store/createPost.store';
import { PostDetailsScreen } from './PostDetailsScreen';

/** Edit one of my posts: loads it into the Create Post draft and reuses the Post Details form. */
export function EditPostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { post, loading } = usePost(id);
  const reset = useCreatePostStore((s) => s.reset);
  const canManage = useCanManagePost();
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

  if (!post && loading) {
    return (
      <Screen>
        <Header title="Edit Post" />
        <ActivityIndicator color={colors.primary} style={styles.spinner} />
      </Screen>
    );
  }

  if (!post || !canManage(post)) {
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
  spinner: { marginTop: 60 },
});

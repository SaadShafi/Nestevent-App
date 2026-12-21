import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { pickMedia } from '@/components/PhotoPicker';
import { Button, Header, Icon, Screen, useToast } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { useSocialStore } from '@/store';
import { colors, radius } from '@/theme';

import { PostMetaFields } from '../components/PostMetaFields';
import { MediaThumb } from '../components/PostVideo';
import { draftMediaKinds, useCreatePostStore } from '../store/createPost.store';

const CARD_W = 240;
const CARD_H = 340;

/**
 * Step 3 of Create Post: caption, location, organization, visibility and media carousel, then Confirm & Upload.
 * Also the Edit Post form when the draft carries `editingId` (see EditPostScreen).
 */
export function PostDetailsScreen() {
  const router = useRouter();
  const toast = useToast();
  const draft = useCreatePostStore();
  const publishPost = useSocialStore((s) => s.publishPost);
  const editPost = useSocialStore((s) => s.editPost);
  const original = useSocialStore((s) => (draft.editingId ? s.posts.find((p) => p.id === draft.editingId) : undefined));
  const editing = !!draft.editingId;
  const [busy, setBusy] = useState(false);
  // API: PATCH /posts/:id can't change media, so the carousel is read-only while editing.
  const mediaLocked = API_ENABLED && editing;

  const addMore = async () => {
    if (mediaLocked) return toast("Photos and videos can't be changed after posting", 'info');
    haptic.light();
    const picked = await pickMedia({ multiple: true, videos: true });
    if (picked.length) draft.addMedia(picked);
  };

  const remove = (uri: string) => {
    if (mediaLocked) return toast("Photos and videos can't be changed after posting", 'info');
    if (draft.media.length <= 1) return toast('A post needs at least one photo or video', 'info');
    haptic.medium();
    draft.removeMedia(uri);
    toast(draft.kinds[uri] === 'video' ? 'Video removed' : 'Photo removed', 'info');
  };

  const confirm = async () => {
    if (draft.media.length === 0 || busy) return;
    const fields = {
      media: draft.media,
      mediaKinds: draftMediaKinds(draft),
      caption: draft.caption.trim(),
      location: draft.location || undefined,
      isPublic: draft.isPublic,
      organizationId: draft.organizationId ?? undefined,
      eventId: original ? original.eventId : draft.mode === 'verified' ? (draft.eventId ?? undefined) : undefined,
    };
    setBusy(true);
    try {
      if (draft.editingId) {
        // EditPostScreen clears the draft on unmount (resetting here would flash the Create Post form).
        await editPost(draft.editingId, fields);
        haptic.success();
        toast('Post updated', 'success');
        if (router.canGoBack()) router.back();
        else router.replace('/');
        return;
      }
      await publishPost(fields);
      haptic.success();
      draft.reset();
      router.replace('/create-post/success');
    } catch (e) {
      haptic.error();
      toast(errorMessage(e, editing ? 'Could not save your changes' : 'Could not upload your post'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      scroll
      keyboard
      glow
      padded={false}
      footer={
        <Button
          title={editing ? 'Save Changes' : 'Confirm & Upload'}
          variant="white"
          disabled={draft.media.length === 0}
          loading={busy}
          onPress={confirm}
        />
      }>
      <View style={styles.padded}>
        <Header title={editing ? 'Edit Post' : 'Create Post'} />
        <PostMetaFields />
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={CARD_W + 16}
        contentContainerStyle={styles.carousel}>
        {draft.media.map((uri) => (
          <Pressable
            key={uri}
            onLongPress={() => remove(uri)}
            delayLongPress={400}
            style={({ pressed }) => [styles.card, pressed && styles.pressed]}
            accessibilityHint="Long press to remove">
            <MediaThumb uri={uri} kind={draft.kinds[uri]} badgeSize={48} />
          </Pressable>
        ))}
        <View style={styles.addWrap}>
          <Pressable onPress={addMore} style={({ pressed }) => [styles.add, pressed && styles.pressed]} accessibilityLabel="Add media">
            <Icon name="add" size={26} color={colors.white} />
          </Pressable>
        </View>
      </ScrollView>
    </Screen>
  );
}

export default PostDetailsScreen;

const styles = StyleSheet.create({
  padded: { paddingHorizontal: 16 },
  carousel: { paddingHorizontal: 16, gap: 16, alignItems: 'center', paddingBottom: 8 },
  card: { width: CARD_W, height: CARD_H, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: colors.surface },
  pressed: { opacity: 0.85 },
  addWrap: { height: CARD_H, justifyContent: 'center' },
  add: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

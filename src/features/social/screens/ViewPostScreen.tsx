import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, Button, ConfirmDialog, EmptyState, Header, Icon, IconButton, Screen, useToast } from '@/components/ui';
import { errorMessage } from '@/api';
import { haptic } from '@/lib/haptics';
import { useSocialStore } from '@/store';
import { colors, radius } from '@/theme';

import { usePost } from '../api';
import { CommentsSheet } from '../components/CommentsSheet';
import { FeedItem } from '../components/FeedItem';
import { ReportSheet } from '../components/ReportSheet';
import { useCanManagePost } from '../components/SelectOrganization';

const GLASS = 'rgba(0,0,0,0.45)';

/** Single post, same layout as the feed item, with a "View Post" overlay header (Edit / Delete on my own posts). */
export function ViewPostScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const focused = useIsFocused();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { height: windowHeight } = useWindowDimensions();
  const { post, loading, error, followersOnly, reload } = usePost(id);
  const removePost = useSocialStore((s) => s.removePost);
  const canManage = useCanManagePost();
  const [containerHeight, setContainerHeight] = useState(0);
  const [comments, setComments] = useState(false);
  const [report, setReport] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleted = useRef(false);

  const onLayout = (e: LayoutChangeEvent) => setContainerHeight(Math.round(e.nativeEvent.layout.height));
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (!post) {
    // Just deleted: we're already navigating back, don't flash "not found".
    if (deleted.current) return <View style={styles.root} />;
    if (loading) {
      return (
        <Screen>
          <Header title="View Post" />
          <ActivityIndicator color={colors.primary} style={styles.spinner} />
        </Screen>
      );
    }
    return (
      <Screen>
        <Header title="View Post" />
        {error ? (
          <EmptyState icon="cloud-offline-outline" title="Couldn't load this post" message={error} />
        ) : followersOnly ? (
          <EmptyState icon="lock-closed-outline" title="Followers only" message="Follow this account to see this post." />
        ) : (
          <EmptyState icon="image-outline" title="Post not found" message="This post may have been removed." />
        )}
        <Button title={error ? 'Try again' : 'Go back'} variant="outline" onPress={error ? () => void reload() : goBack} />
      </Screen>
    );
  }

  const mine = canManage(post);

  const onDelete = async () => {
    try {
      deleted.current = true;
      await removePost(post.id);
      haptic.success();
      toast('Post deleted', 'success');
      goBack();
    } catch (e) {
      deleted.current = false;
      haptic.error();
      toast(errorMessage(e, 'Could not delete the post'), 'error');
    }
  };

  return (
    <View style={styles.root} onLayout={onLayout}>
      <StatusBar style="light" />
      <FeedItem
        post={post}
        height={containerHeight || windowHeight}
        bottomPadding={Math.max(insets.bottom, 16) + 8}
        onOpenComments={() => setComments(true)}
        onReport={() => setReport(true)}
        active={focused}
        controlsTop={insets.top + 56}
      />
      <View pointerEvents="box-none" style={[styles.overlay, { paddingTop: insets.top }]}>
        {mine ? (
          <View style={styles.ownerHeader}>
            <AppText variant="h3" numberOfLines={1} style={styles.ownerTitle} pointerEvents="none">
              View Post
            </AppText>
            <IconButton name="chevron-back" backgroundColor={GLASS} onPress={goBack} accessibilityLabel="Go back" />
            <View style={styles.flex} />
            <View style={styles.pills}>
              <Pressable
                onPress={() => {
                  haptic.light();
                  router.push(`/post/${post.id}/edit`);
                }}
                style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Edit post">
                <Icon name="pencil" size={12} color={colors.white} />
                <AppText variant="captionMedium">Edit</AppText>
              </Pressable>
              <Pressable
                onPress={() => {
                  haptic.light();
                  setConfirmDelete(true);
                }}
                style={({ pressed }) => [styles.pill, styles.deletePill, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Delete post">
                <Icon name="trash-outline" size={13} color={colors.danger} />
                <AppText variant="captionMedium" color={colors.danger}>
                  Delete
                </AppText>
              </Pressable>
            </View>
          </View>
        ) : (
          <Header
            title="View Post"
            overlay
            right={
              <IconButton name="information-circle" backgroundColor={GLASS} onPress={() => setReport(true)} accessibilityLabel="Report post" />
            }
          />
        )}
      </View>
      <CommentsSheet postId={comments ? post.id : null} visible={comments} onClose={() => setComments(false)} />
      <ReportSheet post={report ? post : null} visible={report} onClose={() => setReport(false)} />
      <ConfirmDialog
        visible={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete post"
        message="This post will be permanently removed along with its likes and comments."
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={onDelete}
      />
    </View>
  );
}

export default ViewPostScreen;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.black },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16 },
  ownerHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 56, marginBottom: 8 },
  ownerTitle: { position: 'absolute', left: 0, right: 0, fontSize: 16, lineHeight: 22, textAlign: 'center' },
  flex: { flex: 1 },
  spinner: { marginTop: 60 },
  pills: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    backgroundColor: GLASS,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  deletePill: { borderColor: 'rgba(255,59,48,0.45)' },
  pressed: { opacity: 0.8 },
});

import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { AppText, Avatar, Button, Icon, useToast } from '@/components/ui';
import type { Post } from '@/data/types';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { haptic } from '@/lib/haptics';
import { shareContent } from '@/lib/share';
import { useEventsStore, useSocialStore } from '@/store';
import { colors, radius } from '@/theme';

import { useUser } from '../api';
import { shortTimeAgo, splitCaption } from '../utils';
import { ActionRail } from './ActionRail';
import { EventMiniCard } from './EventMiniCard';
import { MediaCarousel } from './MediaCarousel';
import { useCanManagePost } from './SelectOrganization';

type Props = {
  post: Post;
  height: number;
  /** Space reserved under the caption block (floating tab bar / safe area). */
  bottomPadding: number;
  onOpenComments: (post: Post) => void;
  onReport: (post: Post) => void;
  /** On screen — videos autoplay only while active. */
  active?: boolean;
  /** Top offset for the video mute toggle (clears the overlaid header). */
  controlsTop?: number;
};

const DOUBLE_TAP_MS = 280;

/** Full-screen feed post: full-bleed media, gradients, author + caption block, event strip and action rail. */
export function FeedItem({ post, height, bottomPadding, onOpenComments, onReport, active = true, controlsTop }: Props) {
  const router = useRouter();
  const toast = useToast();
  const user = useUser(post.authorId);
  const catalogEvent = useEventsStore((s) => (post.eventId ? s.events.find((e) => e.id === post.eventId) : undefined));
  const postEvent = useSocialStore((s) => (post.eventId ? s.postEvents[post.eventId] : undefined));
  const event = catalogEvent ?? postEvent;
  const org = useEventsStore((s) => (post.organizationId ? s.organizations.find((o) => o.id === post.organizationId) : undefined));
  // API: a post published as an organization has the organization as its author.
  const orgAuthor = !!post.organizationId && post.authorId === post.organizationId;
  const followingUser = useSocialStore((s) => s.following.includes(post.authorId));
  const followingOrg = useEventsStore((s) => orgAuthor && s.followedOrgs.includes(post.authorId));
  const toggleFollowOrg = useEventsStore((s) => s.toggleFollowOrg);
  const following = orgAuthor ? followingOrg : followingUser;
  // S1: organization posts show the organization's own name and logo.
  const author = { displayName: (orgAuthor && org?.name) || user.displayName, avatar: (orgAuthor && org?.logo) || user.avatar };
  const canManage = useCanManagePost();
  const requested = useSocialStore((s) => s.requested.includes(post.authorId));
  const { toggleLike, toggleSave, toggleFollow, share } = useSocialStore();
  const fail = (e: unknown) => toast(errorMessage(e), 'error');
  // X15: signed-out browsing — likes, saves, follows and comments ask to sign in.
  const requireAuth = useRequireAuth();
  const [expanded, setExpanded] = useState(false);
  const lastTap = useRef(0);
  const heartScale = useRef(new Animated.Value(0)).current;
  const heartOpacity = useRef(new Animated.Value(0)).current;
  const { title, body } = splitCaption(post.caption);

  const popHeart = () => {
    heartScale.setValue(0);
    heartOpacity.setValue(1);
    Animated.sequence([
      Animated.spring(heartScale, { toValue: 1.15, useNativeDriver: true, damping: 10, stiffness: 240 }),
      Animated.parallel([
        Animated.timing(heartScale, { toValue: 1, duration: 120, useNativeDriver: true }),
        Animated.timing(heartOpacity, { toValue: 0, duration: 380, delay: 260, useNativeDriver: true }),
      ]),
    ]).start();
  };

  const like = () =>
    requireAuth(() => {
      haptic.medium();
      toggleLike(post.id).catch(fail);
      if (!post.likedByMe) popHeart();
    });

  const onImagePress = () => {
    const now = Date.now();
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0;
      if (!post.likedByMe) like();
      else popHeart();
    } else {
      lastTap.current = now;
    }
  };

  // E5: `shareUrl` is null when the server has no public web origin — no Share then.
  const shareUrl = API_ENABLED ? post.shareUrl : `https://nest.app/p/${post.id}`;
  const onShare = async () => {
    haptic.light();
    await shareContent({
      title: title || `${author.displayName} on Nest`,
      message: post.caption || `Check out ${author.displayName}'s post on Nest`,
      url: shareUrl,
    });
    void share(post.id);
  };

  const openAuthor = () =>
    orgAuthor
      ? router.push({ pathname: '/organization/[id]', params: { id: post.authorId } })
      : router.push({ pathname: '/user/[id]', params: { id: post.authorId } });

  return (
    <View style={[styles.item, { height }]}>
      <MediaCarousel
        media={post.media}
        kinds={post.mediaKinds}
        height={height}
        active={active}
        controlsTop={controlsTop}
        onPress={onImagePress}
        onLongPress={() => onReport(post)}
      />
      <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.75)', 'transparent']} style={styles.topGrad} />
      <LinearGradient
        pointerEvents="none"
        colors={['transparent', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.95)']}
        locations={[0, 0.45, 1]}
        style={styles.bottomGrad}
      />

      <Animated.View
        pointerEvents="none"
        style={[styles.bigHeart, { opacity: heartOpacity, transform: [{ scale: heartScale }] }]}>
        <Icon name="heart" size={110} color="#FF3040" />
      </Animated.View>

      <View style={[styles.bottom, { paddingBottom: bottomPadding }]} pointerEvents="box-none">
        <View style={styles.row} pointerEvents="box-none">
          <View style={styles.captionCol}>
            <View style={styles.authorRow}>
              <Pressable onPress={openAuthor} style={styles.author} hitSlop={6}>
                <Avatar uri={author.avatar} size={32} />
                <View>
                  <AppText variant="title" numberOfLines={1}>
                    {author.displayName}
                  </AppText>
                  <AppText variant="caption" secondary>
                    {shortTimeAgo(post.createdAt)}
                    {post.editedAt ? ' · Edited' : ''}
                  </AppText>
                </View>
              </Pressable>
              {!canManage(post) ? (
                <Button
                  title={following ? 'Following' : requested ? 'Requested' : 'Follow'}
                  variant="outlinePrimary"
                  size="sm"
                  fullWidth={false}
                  style={styles.follow}
                  onPress={() => requireAuth(() => (orgAuthor ? toggleFollowOrg(post.authorId) : void toggleFollow(post.authorId).catch(fail)))}
                />
              ) : null}
            </View>
            {org && !orgAuthor ? <OrgTag name={org.name} logo={org.logo} onPress={() => router.push({ pathname: '/organization/[id]', params: { id: org.id } })} /> : null}
            <Pressable onPress={() => setExpanded((e) => !e)}>
              {title ? (
                <AppText variant="h3" numberOfLines={expanded ? undefined : 1}>
                  {title}
                </AppText>
              ) : null}
              {body ? (
                <AppText variant="body" secondary numberOfLines={expanded ? undefined : 2} style={styles.body}>
                  {body}
                </AppText>
              ) : null}
            </Pressable>
          </View>
          <View style={styles.railCol}>
            <ActionRail
              post={post}
              onLike={like}
              onComment={() => requireAuth(() => onOpenComments(post))}
              onShare={shareUrl ? onShare : undefined}
              onSave={() =>
                requireAuth(() => {
                  haptic.selection();
                  toggleSave(post.id).catch(fail);
                })
              }
            />
          </View>
        </View>
        {event ? (
          <View style={styles.eventWrap}>
            <EventMiniCard event={event} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Logo + name pill linking a post to the organization it was published under. */
export function OrgTag({ name, logo, onPress }: { name: string; logo: string; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.orgTag, pressed && styles.pressed]}
      accessibilityRole="link"
      accessibilityLabel={`Organization ${name}`}>
      <Image source={{ uri: logo }} style={styles.orgLogo} contentFit="cover" />
      <AppText variant="captionMedium" numberOfLines={1} style={styles.orgName}>
        {name}
      </AppText>
      <Icon name="checkmark-circle" size={12} color={colors.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  orgTag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    maxWidth: '100%',
    paddingLeft: 3,
    paddingRight: 10,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  orgLogo: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.surfaceHigh },
  orgName: { flexShrink: 1 },
  pressed: { opacity: 0.8 },
  item: { width: '100%', backgroundColor: colors.black, overflow: 'hidden' },
  topGrad: { position: 'absolute', top: 0, left: 0, right: 0, height: 220 },
  bottomGrad: { position: 'absolute', bottom: 0, left: 0, right: 0, height: '55%' },
  bigHeart: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  captionCol: { flex: 1, gap: 8 },
  railCol: { width: 48, alignItems: 'center' },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  author: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  follow: { height: 28, paddingHorizontal: 14 },
  body: { color: '#E6E6E6' },
  eventWrap: { marginTop: 14 },
});

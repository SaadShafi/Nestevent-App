import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { EventCard } from '@/components/EventCard';
import { API_ENABLED, errorMessage } from '@/api';
import { AppText, Avatar, BottomSheet, ConfirmDialog, EmptyState, Header, Icon, IconButton, Screen, useToast } from '@/components/ui';
import { IMG } from '@/data/images';
import { USER_ATTENDING } from '@/data/mock';
import { useProfile } from '@/features/social/api';
import { ReportSheet } from '@/features/social/components/ReportSheet';
import { isEventPast } from '@/lib/eventStatus';
import { haptic } from '@/lib/haptics';
import { shareContent } from '@/lib/share';
import { useAuthStore, useChatStore, useEventsStore, useSocialStore } from '@/store';
import { colors, fonts, radius } from '@/theme';

import { PostGrid } from '../components/PostGrid';
import { ProfileHero } from '../components/ProfileHero';
import { RemotePostGrid } from '../components/RemotePostGrid';
import { SocialIconRow } from '../components/SocialIconRow';
import { StatsRow } from '../components/StatsRow';

type Tab = 'posts' | 'events';

/** Two equal-width tabs (Posts / Joined Events); the active one is the orange gradient pill. */
function HalfTabs({ value, onChange }: { value: Tab; onChange: (t: Tab) => void }) {
  const items: { key: Tab; label: string }[] = [
    { key: 'posts', label: 'Posts' },
    { key: 'events', label: 'Joined Events' },
  ];
  return (
    <View style={styles.tabs}>
      {items.map((it) => {
        const active = it.key === value;
        return (
          <Pressable
            key={it.key}
            onPress={() => {
              haptic.selection();
              onChange(it.key);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={styles.tab}>
            {active ? <LinearGradient colors={['#FB8100', '#DC4600']} style={StyleSheet.absoluteFill} /> : null}
            <AppText variant={active ? 'title' : 'bodyMedium'} color={active ? colors.text : colors.textSecondary}>
              {it.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Figma Follow / Message pill: flat orange, or the darker orange gradient once following. */
function ActionPill({ label, onPress, gradient }: { label: string; onPress: () => void; gradient?: boolean }) {
  return (
    <Pressable
      onPress={() => {
        haptic.light();
        onPress();
      }}
      accessibilityRole="button"
      style={({ pressed }) => [styles.pill, pressed && styles.pressed]}>
      {gradient ? <LinearGradient colors={['#FB8100', '#DC4600']} style={StyleSheet.absoluteFill} /> : null}
      <AppText numberOfLines={1} style={styles.pillText}>
        {label}
      </AppText>
    </Pressable>
  );
}

function Stars({ rating }: { rating: number }) {
  return (
    <View style={styles.stars}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Icon key={i} name={i <= Math.round(rating) ? 'star' : 'star-outline'} size={13} color={i <= Math.round(rating) ? colors.primary : colors.textMuted} />
      ))}
      <AppText variant="caption" secondary style={styles.ratingText}>
        {rating.toFixed(1)}
      </AppText>
    </View>
  );
}

/** Another user's profile: Follow / Message beside the counts, then Posts / Joined Events tabs. */
export function UserDetailsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const role = useAuthStore((s) => s.role);
  const toast = useToast();
  const following = useSocialStore((s) => s.following);
  const requested = useSocialStore((s) => s.requested);
  const blockedIds = useSocialStore((s) => s.blocked);
  const toggleFollow = useSocialStore((s) => s.toggleFollow);
  const block = useSocialStore((s) => s.block);
  const unblock = useSocialStore((s) => s.unblock);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const openConversationWith = useChatStore((s) => s.openConversationWith);
  const events = useEventsStore((s) => s.events);
  const posts = useSocialStore((s) => s.posts);
  const [tab, setTab] = useState<Tab>('posts');

  const userId = id ?? 'me';
  const profile = useProfile(userId);

  // Public posts by this user (organization posts they made on an org's behalf live on the org page).
  const userPosts = useMemo(
    () => posts.filter((p) => p.authorId === userId && p.isPublic && !p.organizationId),
    [posts, userId],
  );

  // Events the user is attending: upcoming soonest first, then past (most recent first).
  const { upcoming, past } = useMemo(() => {
    // API: there is no "events a user attends" endpoint yet — the tab stays empty.
    const ids = API_ENABLED ? [] : (USER_ATTENDING[userId] ?? []);
    const joined = events.filter((e) => ids.includes(e.id));
    const byDate = (a: { startDate: string }, b: { startDate: string }) =>
      new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
    return {
      upcoming: joined.filter((e) => !isEventPast(e)).sort(byDate),
      past: joined.filter((e) => isEventPast(e)).sort((a, b) => byDate(b, a)),
    };
  }, [events, userId]);

  if (userId === 'me') {
    return <Redirect href={role === 'organizer' ? '/(organizer)/(tabs)/profile' : '/(guest)/(tabs)/profile'} />;
  }

  const user = profile.user;
  const isFollowing = following.includes(user.id);
  const isRequested = requested.includes(user.id);
  const isBlocked = blockedIds.includes(user.id);

  if (API_ENABLED && !user.displayName) {
    return (
      <Screen>
        <Header title="Details" />
        {profile.loading ? (
          <ActivityIndicator color={colors.primary} style={styles.spinner} />
        ) : (
          <>
            <EmptyState icon="person-outline" title={profile.error ? "Couldn't load this profile" : 'User not found'} message={profile.error ?? undefined} />
            {profile.error ? (
              <AppText variant="label" color={colors.primary} center onPress={() => void profile.reload()}>
                Try again
              </AppText>
            ) : null}
          </>
        )}
      </Screen>
    );
  }

  const onFollow = () => {
    isFollowing || isRequested ? haptic.selection() : haptic.success();
    toggleFollow(user.id).catch((e) => toast(errorMessage(e), 'error'));
  };

  const onBlock = async () => {
    try {
      if (isBlocked) {
        await unblock(user.id);
        toast(`${user.displayName} unblocked`, 'success');
      } else {
        await block(user.id);
        toast(`${user.displayName} blocked`, 'success');
      }
      haptic.success();
      void profile.reload();
    } catch (e) {
      haptic.error();
      toast(errorMessage(e), 'error');
    }
  };

  const onMessage = () => {
    const convId = openConversationWith(user.id);
    router.push(`/messages/${convId}` as never);
  };

  const onShare = () => {
    haptic.light();
    shareContent({
      title: user.displayName,
      message: `Check out ${user.displayName} on Nest Event`,
      url: `https://nest.app/u/${user.id}`,
    });
  };

  const overlay = (
    <Header
      title="Details"
      overlay
      titleColor={colors.white}
      style={styles.header}
      right={
        API_ENABLED ? (
          <IconButton name="ellipsis-horizontal" backgroundColor="rgba(0,0,0,0.45)" onPress={() => setMenuOpen(true)} accessibilityLabel="More options" />
        ) : undefined
      }
    />
  );
  const privateLocked = API_ENABLED && profile.isPrivate && !isFollowing;

  return (
    <Screen padded={false} scroll edges={[]}>
      <ProfileHero cover={user.cover ?? IMG.coverStage} height={240} overlay={overlay} wave>
        <View style={styles.identity}>
          <Avatar uri={user.avatar} size={64} />
          <View style={styles.identityText}>
            <View style={styles.nameRow}>
              <AppText variant="h1" numberOfLines={1} style={styles.name}>
                {user.displayName}
              </AppText>
              {user.verified ? <Icon name="checkmark-circle" size={20} color={colors.primary} /> : null}
              <Pressable
                onPress={onShare}
                accessibilityRole="button"
                accessibilityLabel="Share profile"
                style={({ pressed }) => [styles.sharePill, pressed && styles.pressed]}>
                <Icon name="arrow-redo-outline" size={14} color={colors.text} />
                <AppText variant="captionMedium">Share</AppText>
              </Pressable>
            </View>
            {user.title ? (
              <AppText variant="caption" secondary>
                {user.title}
              </AppText>
            ) : null}
            <View style={styles.pinRow}>
              <Icon name="location-sharp" size={14} color={colors.primary} />
              <AppText variant="caption" numberOfLines={1}>
                {user.location}
              </AppText>
              {user.rating != null ? <Stars rating={user.rating} /> : null}
            </View>
          </View>
        </View>

        {user.bio ? (
          <AppText secondary style={styles.bio}>
            {user.bio}
          </AppText>
        ) : null}

        <SocialIconRow user={user} />

        <StatsRow
          posts={user.posts}
          followers={user.followers}
          following={user.following}
          statsGap={20}
          style={styles.statsCard}
          action={
            <View style={styles.actions}>
              <ActionPill label={isFollowing ? 'Following' : isRequested ? 'Requested' : 'Follow'} gradient={isFollowing || isRequested} onPress={onFollow} />
              <ActionPill label="Message" onPress={onMessage} />
            </View>
          }
        />

        <HalfTabs value={tab} onChange={setTab} />
        {tab === 'posts' ? (
          API_ENABLED ? (
            privateLocked ? (
              <EmptyState icon="lock-closed-outline" title="This account is private" message={`Follow ${user.firstName} to see their posts.`} />
            ) : (
              <RemotePostGrid userId={user.id} emptyMessage={`${user.firstName} hasn't posted anything yet.`} privateMessage={`Follow ${user.firstName} to see their posts.`} />
            )
          ) : userPosts.length ? (
            <PostGrid posts={userPosts} />
          ) : (
            <EmptyState icon="images-outline" title="No posts yet" message={`${user.firstName} hasn't posted anything yet.`} />
          )
        ) : (
          <View style={styles.events}>
            {upcoming.length || past.length ? (
              <>
                {upcoming.map((e) => (
                  <EventCard key={e.id} event={e} />
                ))}
                {past.length ? (
                  <>
                    <AppText variant="h3" style={[styles.pastTitle, !upcoming.length && styles.pastTitleFirst]}>
                      Past
                    </AppText>
                    {past.map((e) => (
                      <EventCard key={e.id} event={e} height={400} style={styles.pastCard} />
                    ))}
                  </>
                ) : null}
              </>
            ) : (
              <EmptyState icon="calendar-outline" title="No joined events" message={`${user.firstName} isn't attending any events yet.`} />
            )}
          </View>
        )}
      </ProfileHero>

      <BottomSheet visible={menuOpen} onClose={() => setMenuOpen(false)} title={user.displayName}>
        <Pressable
          onPress={() => {
            setMenuOpen(false);
            setReportOpen(true);
          }}
          style={({ pressed }) => [styles.menuRow, pressed && styles.pressed]}
          accessibilityRole="button">
          <Icon name="flag-outline" size={20} color={colors.text} />
          <AppText variant="title">Report profile</AppText>
        </Pressable>
        <Pressable
          onPress={() => {
            setMenuOpen(false);
            if (isBlocked) void onBlock();
            else setConfirmBlock(true);
          }}
          style={({ pressed }) => [styles.menuRow, pressed && styles.pressed]}
          accessibilityRole="button">
          <Icon name="ban-outline" size={20} color={colors.danger} />
          <AppText variant="title" color={colors.danger}>
            {isBlocked ? 'Unblock' : 'Block'} {user.firstName || user.displayName}
          </AppText>
        </Pressable>
      </BottomSheet>
      <ReportSheet
        target={reportOpen ? { type: 'user', id: user.id, title: user.displayName, subtitle: user.bio, image: user.avatar || undefined } : null}
        visible={reportOpen}
        onClose={() => setReportOpen(false)}
      />
      <ConfirmDialog
        visible={confirmBlock}
        onClose={() => setConfirmBlock(false)}
        title={`Block ${user.displayName}?`}
        message="They won't be able to message you or see your content, and you won't see theirs."
        confirmLabel="Block"
        confirmVariant="danger"
        onConfirm={onBlock}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flex: 1, marginBottom: 0 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  identityText: { flex: 1, gap: 3 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1 },
  pinRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stars: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: 8 },
  ratingText: { marginLeft: 4 },
  bio: { marginTop: 18, lineHeight: 21 },
  statsCard: { paddingVertical: 8, paddingLeft: 10, paddingRight: 8 },
  actions: { flexDirection: 'row', gap: 4 },
  pill: {
    height: 45,
    minWidth: 70,
    paddingHorizontal: 8,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pillText: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 18, color: colors.white },
  pressed: { opacity: 0.85 },
  tabs: { flexDirection: 'row', marginTop: 20, gap: 8 },
  tab: { flex: 1, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  events: { marginTop: 20 },
  spinner: { marginTop: 60 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  pastTitle: { marginTop: 8, marginBottom: 12 },
  pastTitleFirst: { marginTop: 0 },
  pastCard: { opacity: 0.7 },
  sharePill: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    height: 30,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceHigh,
  },
});

export default UserDetailsScreen;

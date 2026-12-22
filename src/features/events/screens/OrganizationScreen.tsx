import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EventCard } from '@/components/EventCard';
import { API_ENABLED } from '@/api';
import { AppText, Button, EmptyState, Header, Icon, IconButton, Screen, SectionHeader } from '@/components/ui';
import { useOrganization } from '@/hooks/useEvent';
import { useOrganizationPosts } from '@/features/social/api';
import { PostThumbGrid } from '@/features/social/components/PostThumbGrid';
import { formatCompact } from '@/lib/format';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { haptic } from '@/lib/haptics';
import { shareContent } from '@/lib/share';
import { useChatStore, useEventsStore } from '@/store';
import { colors, layout, radius } from '@/theme';

import { useOrganizationPage } from '../useOrganizationPage';

const HERO_H = 240;
const GLASS = 'rgba(0,0,0,0.45)';

export function OrganizationScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const org = useOrganization(id);
  const { upcoming, past } = useOrganizationPage(id);
  const posts = useOrganizationPosts(id);
  const followed = useEventsStore((s) => s.followedOrgs.includes(id ?? ''));
  const toggleFollowOrg = useEventsStore((s) => s.toggleFollowOrg);
  const openConversationWith = useChatStore((s) => s.openConversationWith);
  const requireAuth = useRequireAuth();


  if (!org) {
    return (
      <Screen>
        <Header title="Details" />
        <EmptyState icon="business-outline" title="Organization not found" />
      </Screen>
    );
  }

  // M1: API chat is a DM with the organization's owner (POST /conversations { participantId: ownerId }); not for my own org.
  const canMessage = !API_ENABLED || (!!org.ownerId && org.ownerId !== 'me');
  const onMessage = () =>
    requireAuth(() => {
      haptic.light();
      const convId = openConversationWith(org.ownerId);
      router.push(`/messages/${convId}`);
    });

  // E5: `shareUrl` is null when the server has no public web origin — no Share then.
  const shareUrl = API_ENABLED ? org.shareUrl : `https://nest.app/o/${org.id}`;
  const onShare = () => shareContent({ title: org.name, message: `Check out ${org.name} on Nest`, url: shareUrl });

  return (
    <View style={styles.root}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 + insets.bottom }}>
        <View style={styles.hero}>
          <Image source={{ uri: org.cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
          <LinearGradient colors={['rgba(0,0,0,0.5)', 'transparent', 'rgba(11,11,11,0.9)']} style={StyleSheet.absoluteFill} />
          <View style={[styles.header, { top: insets.top }]}>
            <Header
          overlay
          title="Details"
          right={shareUrl ? <IconButton name="share-social-outline" backgroundColor={GLASS} onPress={onShare} accessibilityLabel="Share" /> : undefined}
        />
          </View>
        </View>

        <View style={styles.sheet}>
          <View style={styles.topRow}>
            <Image source={{ uri: org.logo }} style={styles.logo} contentFit="cover" />
            <View style={styles.flex}>
              <View style={styles.nameRow}>
                <AppText variant="h1" numberOfLines={1} style={styles.name}>
                  {org.name}
                </AppText>
                {org.verified ? <Icon name="checkmark-circle" size={20} color={colors.primary} /> : null}
              </View>
              <AppText variant="caption" secondary>
                {org.categories[0] ?? org.type} · {formatCompact(org.followers)} followers
              </AppText>
              {/* R5: the rating opens the organization's reviews. */}
              <Pressable
                onPress={() => router.push(`/organization/${org.id}/reviews` as never)}
                hitSlop={8}
                style={styles.rating}
                accessibilityRole="button"
                accessibilityLabel="See reviews">
                <Icon name="star" size={13} color={colors.primary} />
                <AppText variant="captionMedium" color={colors.primary}>
                  {org.rating.toFixed(1)}
                </AppText>
                <AppText variant="caption" secondary>
                  ({formatCompact(org.ratingCount)}+)
                </AppText>
                <Icon name="chevron-forward" size={12} color={colors.textSecondary} />
              </Pressable>
            </View>
          </View>

          {org.description ? (
            <AppText secondary style={styles.description}>
              {org.description}
            </AppText>
          ) : null}

          <View style={styles.actions}>
            <Button
              title={followed ? 'Following' : 'Follow'}
              variant={followed ? 'primary' : 'outline'}
              size="md"
              style={styles.flex}
              onPress={() =>
                requireAuth(() => {
                  haptic.selection();
                  toggleFollowOrg(org.id);
                })
              }
            />
            {canMessage ? <Button title="Message" size="md" style={styles.flex} onPress={onMessage} /> : null}
            {shareUrl ? <IconButton name="share-social-outline" size={46} onPress={onShare} accessibilityLabel="Share organization" /> : null}
          </View>

          <SectionHeader title="Upcoming Events" />
          {upcoming.length ? (
            upcoming.map((e) => <EventCard key={e.id} event={e} />)
          ) : (
            <EmptyState
              icon="calendar-outline"
              title="No upcoming events"
              message={past.length ? 'Check back soon for new events.' : 'This organizer has not published any events.'}
            />
          )}

          <View style={styles.section}>
            <SectionHeader title="Posts" />
            {posts.data.length ? (
              <>
                <PostThumbGrid posts={posts.data} />
                {API_ENABLED && posts.hasMore ? (
                  <Pressable onPress={() => void posts.loadMore()} disabled={posts.loading} style={styles.more} accessibilityRole="button">
                    {posts.loading ? <ActivityIndicator color={colors.textSecondary} /> : <AppText variant="captionMedium">Load more</AppText>}
                  </Pressable>
                ) : null}
              </>
            ) : API_ENABLED && posts.loading ? (
              <ActivityIndicator color={colors.primary} style={styles.more} />
            ) : (
              <EmptyState icon="images-outline" title="No posts yet" message={`${org.name} hasn't shared anything yet.`} />
            )}
          </View>

          {past.length ? (
            <View style={styles.section}>
              <SectionHeader title="Past Events" />
              {past.map((e) => (
                <EventCard key={e.id} event={e} />
              ))}
            </View>
          ) : null}
        </View>
      </ScrollView>

    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  hero: { height: HERO_H, backgroundColor: colors.surface },
  sheet: {
    marginTop: -32,
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    paddingHorizontal: layout.screenPadding,
    paddingTop: 20,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  logo: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.surfaceHigh, borderWidth: 3, borderColor: colors.bg },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1 },
  rating: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, marginTop: 2 },
  description: { marginTop: 16, lineHeight: 22 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 20, marginBottom: 12 },
  header: { position: 'absolute', left: layout.screenPadding, right: layout.screenPadding },
  section: { marginTop: 16 },
  more: { alignItems: 'center', paddingVertical: 16 },
});

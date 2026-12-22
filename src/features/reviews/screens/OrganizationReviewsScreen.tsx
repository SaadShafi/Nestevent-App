import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED } from '@/api';
import { AppText, EmptyState, Header, Screen } from '@/components/ui';
import { useOrganization } from '@/hooks/useEvent';
import { useEventsStore } from '@/store';
import { colors, fonts, radius } from '@/theme';

import { StarRating } from '../components/StarRating';
import { RATING_LABELS, averageRating, useOrganizationReviews } from '../utils';
import { ReviewCard } from './RatingReviewsScreen';

/** R5: "Reviews" of an organization — overall score, per-star counts and the reviews of all its events. */
export function OrganizationReviewsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const org = useOrganization(id);
  const events = useEventsStore((s) => s.events);
  const { reviews, summary, loading, error, hasMore, loadMore, refresh } = useOrganizationReviews(id);

  // API: the server summary counts every review; fall back to the organization's own rating, then the loaded list.
  const avg = summary ? summary.avg : reviews.length ? averageRating(reviews) : (org?.rating ?? 0);
  const total = summary ? summary.count : reviews.length;
  const counts = RATING_LABELS.map((l) => (summary ? (summary.distribution[l.stars] ?? 0) : reviews.filter((r) => Math.round(r.rating) === l.stars).length));
  const eventTitle = (eventId: string) => events.find((e) => e.id === eventId)?.title;

  return (
    <Screen scroll glow>
      <Header title="Rating & Reviews" />
      {org ? (
        <AppText variant="label" secondary center numberOfLines={1}>
          {org.name}
        </AppText>
      ) : null}

      <View style={styles.overall}>
        <AppText style={styles.bigNumber}>{avg.toFixed(1)}</AppText>
        <View style={styles.overallRight}>
          <StarRating value={avg} size={22} gap={3} />
          <AppText variant="label" secondary>
            Based On {total} Rating{total === 1 ? '' : 's'}
          </AppText>
        </View>
      </View>

      <View style={styles.tiles}>
        {RATING_LABELS.map((l, i) => (
          <View key={l.stars} style={[styles.tile, i === RATING_LABELS.length - 1 && styles.tileWide]}>
            <View style={styles.inline}>
              <AppText variant="label" numberOfLines={1} style={styles.flex}>
                {l.label}
              </AppText>
              <AppText variant="captionMedium" color={counts[i] ? colors.primaryLight : colors.textMuted}>
                {counts[i]}
              </AppText>
            </View>
            <StarRating value={l.stars} size={18} gap={4} />
          </View>
        ))}
      </View>

      {reviews.length ? (
        <>
          {reviews.map((r) => (
            <ReviewCard key={r.id} review={r} context={eventTitle(r.eventId)} />
          ))}
          {hasMore || (API_ENABLED && loading) ? (
            <Pressable onPress={() => void loadMore()} disabled={loading} style={styles.more} accessibilityRole="button">
              {loading ? <ActivityIndicator color={colors.textSecondary} /> : <AppText variant="captionMedium">Load more reviews</AppText>}
            </Pressable>
          ) : null}
        </>
      ) : API_ENABLED && loading ? (
        <ActivityIndicator color={colors.primary} style={styles.spinner} />
      ) : API_ENABLED && error ? (
        <>
          <EmptyState icon="cloud-offline-outline" title="Couldn't load reviews" message={error} />
          <AppText variant="label" color={colors.primary} center onPress={() => void refresh()}>
            Try again
          </AppText>
        </>
      ) : (
        <EmptyState icon="chatbubble-ellipses-outline" title="No reviews yet" message="Reviews from guests of this organizer's events will appear here." />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  overall: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18, marginTop: 10, marginBottom: 24 },
  bigNumber: { fontFamily: fonts.bold, fontSize: 52, lineHeight: 60, color: colors.text },
  overallRight: { gap: 6 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 16 },
  tile: { flexBasis: '47%', flexGrow: 1, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, gap: 10 },
  tileWide: { flexBasis: '100%' },
  more: { alignItems: 'center', paddingVertical: 12 },
  spinner: { marginTop: 24 },
});

export default OrganizationReviewsScreen;

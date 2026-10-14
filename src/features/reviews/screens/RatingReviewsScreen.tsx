import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText, Avatar, Button, EmptyState, Header, Icon, Screen } from '@/components/ui';
import { findUser } from '@/data/mock';
import type { Review } from '@/data/types';
import { useEvent } from '@/hooks/useEvent';
import { timeAgo } from '@/lib/format';
import { colors, fonts, radius } from '@/theme';

import { StarRating } from '../components/StarRating';
import { RATING_LABELS, averageRating, useCanReview, useEventReviews, useMyReview } from '../utils';

const AVATAR = 36;

function ReviewCard({ review }: { review: Review }) {
  const author = review.anonymous ? null : findUser(review.authorId);
  return (
    <View style={styles.reviewCard}>
      <View style={styles.reviewHead}>
        {author ? (
          <Avatar uri={author.avatar} size={AVATAR} />
        ) : (
          <View style={styles.anonAvatar}>
            <Icon name="person" size={22} color="#9A9A9A" />
          </View>
        )}
        <View style={styles.reviewWho}>
          <View style={styles.nameRow}>
            <AppText variant="title" numberOfLines={1} style={styles.flex}>
              {author ? (review.authorId === 'me' ? `${author.displayName} (You)` : author.displayName) : 'Anonymous User'}
            </AppText>
            <AppText variant="caption" secondary>
              {timeAgo(review.createdAt)}
            </AppText>
          </View>
          <View style={styles.inline}>
            <StarRating value={review.rating} size={12} gap={2} />
            <AppText variant="caption" secondary>
              {review.rating.toFixed(1)}
            </AppText>
          </View>
        </View>
      </View>
      {review.text ? (
        <AppText variant="caption" style={styles.reviewText}>
          {review.text}
        </AppText>
      ) : null}
    </View>
  );
}

/** "Rating & Reviews" — overall score, per-star breakdown and the review list for one event (guest + organizer). */
export function RatingReviewsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const reviews = useEventReviews(id);
  const canReview = useCanReview(id);
  const mine = useMyReview(id);

  if (!event) {
    return (
      <Screen>
        <Header title="Rating & Reviews" />
        <EmptyState icon="star-outline" title="Event not found" />
      </Screen>
    );
  }

  const avg = averageRating(reviews);
  const counts = RATING_LABELS.map((l) => reviews.filter((r) => Math.round(r.rating) === l.stars).length);
  const writeReview = () => router.push({ pathname: '/event/[id]/review', params: { id: event.id } });

  return (
    <Screen
      scroll
      glow
      footer={canReview && !mine ? <Button title="Write a Review" variant="white" onPress={writeReview} /> : undefined}>
      <Header title="Rating & Reviews" />

      <AppText variant="h2" center>
        Overall Rating
      </AppText>
      <View style={styles.overall}>
        <AppText style={styles.bigNumber}>{avg.toFixed(1)}</AppText>
        <View style={styles.overallRight}>
          <StarRating value={avg} size={22} gap={3} />
          <AppText variant="label" secondary>
            Based On {reviews.length} Rating{reviews.length === 1 ? '' : 's'}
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
        reviews.map((r) => <ReviewCard key={r.id} review={r} />)
      ) : (
        <EmptyState
          icon="chatbubble-ellipses-outline"
          title="No reviews yet"
          message={canReview ? 'You attended this event — be the first to share how it went.' : 'Reviews from guests will appear here after the event.'}
        />
      )}

      {mine ? (
        <Button title="Edit Your Review" variant="outline" size="md" onPress={writeReview} style={styles.edit} />
      ) : null}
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
  reviewCard: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, marginBottom: 16 },
  reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  anonAvatar: {
    width: AVATAR,
    height: AVATAR,
    borderRadius: AVATAR / 2,
    backgroundColor: '#D9D9D9',
    alignItems: 'flex-end',
    justifyContent: 'center',
    overflow: 'hidden',
    flexDirection: 'row',
  },
  reviewWho: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reviewText: { marginTop: 10, lineHeight: 18 },
  edit: { marginTop: 4 },
});

export default RatingReviewsScreen;

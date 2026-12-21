import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { reviewGateMessage } from '@/api/ext/social';
import { EventCard } from '@/components/EventCard';
import { AppText, Button, EmptyState, Header, Input, Screen, Toggle, useToast } from '@/components/ui';
import { useEvent } from '@/hooks/useEvent';
import { isEventPast } from '@/lib/eventStatus';
import { haptic } from '@/lib/haptics';
import { useReviewsStore } from '@/store';
import { colors, layout } from '@/theme';

import { StarRating } from '../components/StarRating';
import { useCanReview, useMyReview, useReviewGate } from '../utils';

const MAX = 200;

/** "Write A Review" — guests (and organizers attending as guests) rate a past event they held a ticket for. */
export function WriteReviewScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const canReview = useCanReview(id);
  const existing = useMyReview(id);
  const submitReview = useReviewsStore((s) => s.submitReview);
  const { gate, loading: gateLoading, error: gateError } = useReviewGate(id);

  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [text, setText] = useState(existing?.text ?? '');
  const [anonymous, setAnonymous] = useState(existing?.anonymous ?? false);
  const [busy, setBusy] = useState(false);

  // API: my review arrives with the gate — prefill once it does.
  const existingId = existing?.id;
  useEffect(() => {
    if (!API_ENABLED || !existing) return;
    setRating(existing.rating);
    setText(existing.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingId]);

  const header = <Header title="Write A Review" left="close" />;

  if (API_ENABLED && event && gateLoading) {
    return (
      <Screen glow>
        {header}
        <ActivityIndicator color={colors.primary} style={styles.spinner} />
      </Screen>
    );
  }

  if (!event || !canReview) {
    return (
      <Screen glow>
        {header}
        <EmptyState
          icon="star-outline"
          title={!event ? 'Event not found' : 'Reviews unavailable'}
          message={
            !event
              ? undefined
              : API_ENABLED
                ? (gateError ?? reviewGateMessage(gate?.reason))
                : !isEventPast(event)
                ? 'You can review this event once it has ended.'
                : 'Only guests who attended this event can leave a review.'
          }
        />
      </Screen>
    );
  }

  const onSubmit = async () => {
    if (!rating || busy) return;
    setBusy(true);
    try {
      await submitReview(event.id, rating, text.trim(), anonymous);
      haptic.success();
      toast(existing ? 'Review updated' : 'Thanks for your review!', 'success');
      router.replace({ pathname: '/event/[id]/reviews', params: { id: event.id } });
    } catch (e) {
      haptic.error();
      toast(errorMessage(e, 'Could not submit your review'), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      scroll
      keyboard
      glow
      header={<View style={styles.headerWrap}>{header}</View>}
      footer={<Button title={existing ? 'Update Review' : 'Submit Review'} variant="white" disabled={!rating} loading={busy} onPress={onSubmit} />}>
      <EventCard event={event} height={390} style={styles.card} />

      <AppText variant="h1" center>
        How Was Your Experience?
      </AppText>
      <AppText secondary center style={styles.sub}>
        Your feedback helps us improve!
      </AppText>
      <StarRating value={rating} onChange={setRating} size={38} gap={10} style={styles.stars} />

      <Input
        placeholder="Write Review....."
        value={text}
        onChangeText={setText}
        multiline
        maxLength={MAX}
        showCounter
        textAlignVertical="top"
      />

      {/* API: reviews have no anonymous flag (PUT /events/:id/reviews/me takes rating + text only). */}
      {API_ENABLED ? null : (
      <View style={styles.anonRow}>
        <View style={styles.anonText}>
          <AppText variant="bodyMedium">Post anonymously</AppText>
          <AppText variant="caption" secondary>
            Your name and photo are hidden from other guests.
          </AppText>
        </View>
        <Toggle value={anonymous} onValueChange={setAnonymous} accessibilityLabel="Post anonymously" />
      </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerWrap: { paddingHorizontal: layout.screenPadding },
  card: { marginTop: 4, marginBottom: 20 },
  sub: { marginTop: 4, color: colors.textSecondary },
  stars: { alignSelf: 'center', marginTop: 16, marginBottom: 24 },
  anonRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  anonText: { flex: 1, gap: 2 },
  spinner: { marginTop: 60 },
});

export default WriteReviewScreen;

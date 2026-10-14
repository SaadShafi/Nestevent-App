import { useMemo } from 'react';

import type { Review } from '@/data/types';
import { isEventPast } from '@/lib/eventStatus';
import { useEventsStore, useReviewsStore, useTicketsStore } from '@/store';

/** Figma breakdown tiles, best first. */
export const RATING_LABELS: { stars: number; label: string }[] = [
  { stars: 5, label: 'Excellent' },
  { stars: 4, label: 'Good' },
  { stars: 3, label: 'Acceptable' },
  { stars: 2, label: 'Improvement Needed' },
  { stars: 1, label: 'Significant Improvement' },
];

/** Reviews for one event, newest first. */
export function useEventReviews(eventId: string | undefined) {
  const reviews = useReviewsStore((s) => s.reviews);
  return useMemo(
    () =>
      reviews
        .filter((r) => r.eventId === eventId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [reviews, eventId],
  );
}

/** The current user's review of an event, if any. */
export function useMyReview(eventId: string | undefined): Review | undefined {
  return useReviewsStore((s) => s.reviews.find((r) => r.eventId === eventId && r.authorId === 'me'));
}

/** True when the viewer holds a ticket for an event that has ended — the condition for leaving a review. */
export function useCanReview(eventId: string | undefined) {
  const hasTicket = useTicketsStore((s) => s.myTickets.some((t) => t.eventId === eventId));
  const event = useEventsStore((s) => s.events.find((e) => e.id === eventId));
  return !!event && hasTicket && isEventPast(event);
}

export function averageRating(reviews: Review[]) {
  if (!reviews.length) return 0;
  return reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
}

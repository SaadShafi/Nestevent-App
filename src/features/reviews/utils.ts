import { useCallback, useEffect, useMemo, useState } from 'react';

import { API_ENABLED, errorMessage } from '@/api';
import type { ReviewSummary } from '@/api/ext/social';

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

/**
 * True when the viewer may review: mock — holds a ticket for an event that has ended; API — the server's
 * `canReview` from GET /events/:id/reviews/me (event ended + checked in). Load it with `useReviewGate`.
 */
export function useCanReview(eventId: string | undefined) {
  const hasTicket = useTicketsStore((s) => s.myTickets.some((t) => t.eventId === eventId));
  const event = useEventsStore((s) => s.events.find((e) => e.id === eventId));
  const gate = useReviewsStore((s) => (eventId ? s.gates[eventId] : undefined));
  if (API_ENABLED) return !!gate?.canReview;
  return !!event && hasTicket && isEventPast(event);
}

/** API: loads the review gate (+ my review). Returns the gate, loading flag and error; no-op in mock mode. */
export function useReviewGate(eventId: string | undefined) {
  const gate = useReviewsStore((s) => (eventId ? s.gates[eventId] : undefined));
  const [loading, setLoading] = useState(API_ENABLED && !!eventId);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!API_ENABLED || !eventId) return;
    setLoading(true);
    try {
      await useReviewsStore.getState().loadGate(eventId);
      setError(null);
    } catch (e) {
      setError(errorMessage(e, 'Could not check whether you can review this event'));
    } finally {
      setLoading(false);
    }
  }, [eventId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { gate, loading: loading && !gate, error, reload };
}

/** API: loads an event's reviews page by page (+ summary). No-op in mock mode. */
export function useEventReviewsSync(eventId: string | undefined) {
  const [loading, setLoading] = useState(API_ENABLED && !!eventId);
  const [error, setError] = useState<string | null>(null);
  const [next, setNext] = useState<number | null>(1);
  const load = useCallback(
    async (page: number) => {
      if (!API_ENABLED || !eventId) return;
      setLoading(true);
      try {
        setNext(await useReviewsStore.getState().loadEventReviews(eventId, page));
        setError(null);
      } catch (e) {
        setError(errorMessage(e, 'Could not load reviews'));
      } finally {
        setLoading(false);
      }
    },
    [eventId],
  );
  useEffect(() => {
    void load(1);
  }, [load]);
  return {
    loading,
    error,
    hasMore: next != null,
    loadMore: () => (next != null && !loading ? load(next) : undefined),
    refresh: () => load(1),
  };
}

/**
 * R5: an organization's reviews. API: GET /organizations/:id/reviews (paged) + summary (stored under `org:<id>`).
 * Mock: reviews of the organization's events.
 */
export function useOrganizationReviews(orgId: string | undefined) {
  const all = useReviewsStore((s) => s.reviews);
  const events = useEventsStore((s) => s.events);
  const summary = useReviewsStore((s) => (API_ENABLED && orgId ? s.summaries[`org:${orgId}`] : undefined));
  const [remote, setRemote] = useState<Review[]>([]);
  const [loading, setLoading] = useState(API_ENABLED && !!orgId);
  const [error, setError] = useState<string | null>(null);
  const [next, setNext] = useState<number | null>(1);
  const load = useCallback(
    async (page: number) => {
      if (!API_ENABLED || !orgId) return;
      setLoading(true);
      try {
        const r = await useReviewsStore.getState().loadOrganizationReviews(orgId, page);
        setRemote((prev) => {
          const base = page === 1 ? [] : prev;
          const seen = new Set(base.map((x) => x.id));
          return [...base, ...r.reviews.filter((x) => !seen.has(x.id))];
        });
        setNext(r.next);
        setError(null);
      } catch (e) {
        setError(errorMessage(e, 'Could not load reviews'));
      } finally {
        setLoading(false);
      }
    },
    [orgId],
  );
  useEffect(() => {
    void load(1);
  }, [load]);

  const reviews = useMemo(() => {
    if (API_ENABLED) return remote;
    const ids = new Set(events.filter((e) => e.organizationId === orgId).map((e) => e.id));
    return all.filter((r) => ids.has(r.eventId)).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [remote, all, events, orgId]);

  return {
    reviews,
    summary,
    loading,
    error,
    hasMore: API_ENABLED && next != null,
    loadMore: () => (next != null && !loading ? load(next) : undefined),
    refresh: () => load(1),
  };
}

/** API: server rating summary of an event (avg, count, per-star distribution); undefined in mock mode. */
export function useReviewSummary(eventId: string | undefined): ReviewSummary | undefined {
  return useReviewsStore((s) => (API_ENABLED && eventId ? s.summaries[eventId] : undefined));
}

export function averageRating(reviews: Review[]) {
  if (!reviews.length) return 0;
  return reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
}

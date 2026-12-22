import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { API_ENABLED, reviewsApi } from '@/api';
import { mapReview, mapReviewSummary, reviewAuthor, type ReviewSummary } from '@/api/ext/social';
import type { ReviewDto } from '@/api/types';
import { REVIEWS } from '@/data/mock';
import type { Review } from '@/data/types';
import { uid } from '@/lib/format';
import { zustandStorage } from '@/lib/storage';

import { useSocialStore } from './social.store';

/** GET /events/:id/reviews/me — may I review, and why not. */
export type ReviewGate = { canReview: boolean; reason?: string };

type ReviewsState = {
  reviews: Review[];
  addReview: (r: Omit<Review, 'id' | 'authorId' | 'createdAt'>) => Review;

  // ---- API mode ----
  /** Rating summary per event id (and per `org:<id>` for organizations). */
  summaries: Record<string, ReviewSummary>;
  gates: Record<string, ReviewGate>;
  /** PUT /events/:id/reviews/me. Mock: addReview. */
  submitReview: (eventId: string, rating: number, text: string, anonymous: boolean) => Promise<Review>;
  /** GET /events/:id/reviews/me → gate + my review. */
  loadGate: (eventId: string) => Promise<ReviewGate>;
  /** One page of an event's reviews (+ summary on page 1). Resolves to the next page or null. */
  loadEventReviews: (eventId: string, page?: number) => Promise<number | null>;
  /** One page of an organization's reviews (+ summary on page 1); returns the mapped reviews and next page. */
  loadOrganizationReviews: (orgId: string, page?: number) => Promise<{ reviews: Review[]; next: number | null }>;
};

/** Server ids are 24-char hex; anything else is bundled mock data. */
const isServerId = (id: string) => /^[a-f0-9]{24}$/i.test(id);

function ingest(current: Review[], incoming: Review[]) {
  const map = new Map(current.filter((r) => isServerId(r.id)).map((r) => [r.id, r]));
  for (const r of incoming) map.set(r.id, r);
  return [...map.values()];
}

function cacheAuthors(dtos: ReviewDto[]) {
  const users = dtos.map(reviewAuthor).filter((u): u is NonNullable<typeof u> => !!u && u.id !== 'me');
  const known = useSocialStore.getState().users;
  // Review authors are partial — only add users we don't know yet.
  const fresh = users.filter((u) => !known[u.id]);
  if (fresh.length) useSocialStore.getState().upsertUsers(fresh);
}

/** Event reviews. Guests leave one per past event from My Tickets → Past. */
export const useReviewsStore = create<ReviewsState>()(
  persist(
    (set, get) => ({
      // API mode: reviews load per event / organization from the server.
      reviews: API_ENABLED ? [] : REVIEWS,
      summaries: {},
      gates: {},
      addReview: (r) => {
        const review: Review = { ...r, id: uid('rv'), authorId: 'me', createdAt: new Date().toISOString() };
        // One review per event per user: a resubmission replaces the earlier one.
        set((s) => ({ reviews: [review, ...s.reviews.filter((x) => !(x.eventId === r.eventId && x.authorId === 'me'))] }));
        return review;
      },

      submitReview: async (eventId, rating, text, anonymous) => {
        if (!API_ENABLED) return get().addReview({ eventId, rating, text, anonymous });
        const review = mapReview(await reviewsApi.upsert(eventId, rating, text || undefined, anonymous), true);
        set((s) => ({ reviews: [review, ...ingest(s.reviews, []).filter((x) => x.id !== review.id && !(x.eventId === eventId && x.authorId === 'me'))] }));
        // The summary changed — refresh it in the background.
        reviewsApi.summary(eventId).then((sum) => set((s) => ({ summaries: { ...s.summaries, [eventId]: mapReviewSummary(sum) } })), () => undefined);
        return review;
      },
      loadGate: async (eventId) => {
        const r = await reviewsApi.mine(eventId);
        const gate = { canReview: r.canReview, reason: r.reason };
        set((s) => {
          const mine = r.review ? mapReview(r.review, true) : null;
          const rest = s.reviews.filter((x) => !(x.eventId === eventId && x.authorId === 'me'));
          return { gates: { ...s.gates, [eventId]: gate }, reviews: mine ? ingest(rest, [mine]) : rest };
        });
        return gate;
      },
      loadEventReviews: async (eventId, page = 1) => {
        const [list, summary] = await Promise.all([reviewsApi.ofEvent(eventId, { page, limit: 20 }), page === 1 ? reviewsApi.summary(eventId).catch(() => null) : null]);
        cacheAuthors(list.data);
        const mapped = list.data.map((r) => mapReview(r));
        set((s) => {
          // Page 1 replaces the event's list (reviews may have been edited / hidden since).
          const base = page === 1 ? s.reviews.filter((x) => x.eventId !== eventId || x.authorId === 'me') : s.reviews;
          // My own review has the same id as the copy from /reviews/me, so it merges instead of duplicating.
          return {
            reviews: ingest(base, mapped),
            summaries: summary ? { ...s.summaries, [eventId]: mapReviewSummary(summary) } : s.summaries,
          };
        });
        return list.pagination.page < list.pagination.totalPages ? page + 1 : null;
      },
      loadOrganizationReviews: async (orgId, page = 1) => {
        const [list, summary] = await Promise.all([
          reviewsApi.ofOrganization(orgId, { page, limit: 20 }),
          page === 1 ? reviewsApi.organizationSummary(orgId).catch(() => null) : null,
        ]);
        cacheAuthors(list.data);
        const reviews = list.data.map((r) => mapReview(r));
        if (summary) set((s) => ({ summaries: { ...s.summaries, [`org:${orgId}`]: mapReviewSummary(summary) } }));
        return { reviews, next: list.pagination.page < list.pagination.totalPages ? page + 1 : null };
      },
    }),
    {
      name: 'nest.reviews',
      storage: zustandStorage,
      // Gates and summaries are always re-fetched; only the reviews list is kept between launches.
      partialize: (s) => ({ reviews: s.reviews }) as unknown as ReviewsState,
      // API mode: drop mock reviews persisted by an older mock build.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<ReviewsState>;
        const reviews = API_ENABLED && p.reviews ? p.reviews.filter((r) => /^[a-f0-9]{24}$/i.test(r.id)) : p.reviews;
        return { ...current, ...p, ...(reviews ? { reviews } : null) };
      },
    },
  ),
);

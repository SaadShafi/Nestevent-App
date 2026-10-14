import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { REVIEWS } from '@/data/mock';
import type { Review } from '@/data/types';
import { uid } from '@/lib/format';
import { zustandStorage } from '@/lib/storage';

type ReviewsState = {
  reviews: Review[];
  addReview: (r: Omit<Review, 'id' | 'authorId' | 'createdAt'>) => Review;
};

/** Event reviews. Guests leave one per past event from My Tickets → Past. */
export const useReviewsStore = create<ReviewsState>()(
  persist(
    (set) => ({
      reviews: REVIEWS,
      addReview: (r) => {
        const review: Review = { ...r, id: uid('rv'), authorId: 'me', createdAt: new Date().toISOString() };
        // One review per event per user: a resubmission replaces the earlier one.
        set((s) => ({ reviews: [review, ...s.reviews.filter((x) => !(x.eventId === r.eventId && x.authorId === 'me'))] }));
        return review;
      },
    }),
    { name: 'nest.reviews', storage: zustandStorage },
  ),
);

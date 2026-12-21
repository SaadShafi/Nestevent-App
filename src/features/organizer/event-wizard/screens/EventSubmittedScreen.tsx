import { useLocalSearchParams, useRouter } from 'expo-router';

import { SuccessScreen } from '@/components/SuccessScreen';

/** "Event Submitted" (or "Event In Review", `?mode=review`) after publishing / saving a new event; "Event Updated" (`?mode=updated`) after editing one. */
export function EventSubmittedScreen() {
  const router = useRouter();
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const updated = mode === 'updated';
  // `?mode=review`: publish returned `pending_review` — admins approve it before guests can see it.
  const review = mode === 'review';
  return (
    <SuccessScreen
      title={updated ? 'Event Updated' : review ? 'Event In Review' : 'Event Submitted'}
      message={
        updated
          ? 'Your changes are live for guests'
          : review
            ? 'Our team reviews new events before they go live. We’ll notify you once it’s approved.'
            : 'Enjoy Events picked based on your interests and location'
      }
      ctaLabel="Go to Home"
      // dismissTo pops every wizard step still on the stack (details → … → review) instead of
      // leaving them mounted under the tabs, where Ticket Types would re-seed the reset draft.
      onCta={() => router.dismissTo('/(organizer)/(tabs)/home')}
      showBack={false}
    />
  );
}

export default EventSubmittedScreen;

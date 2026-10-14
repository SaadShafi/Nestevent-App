import { useRouter } from 'expo-router';

import { SuccessScreen } from '@/components/SuccessScreen';
import { useAuthStore } from '@/store';

export function OrganizationSuccessScreen() {
  const router = useRouter();
  const becomeOrganizer = useAuthStore((s) => s.becomeOrganizer);
  return (
    <SuccessScreen
      title="Organization Successfully"
      message="Your organization is ready. Create your first event, sell tickets and track sales from your dashboard."
      ctaLabel="Go to Home"
      // Pop Create Organization + Team & Roles first so they don't linger under the tabs
      // (onboarding has no tabs beneath them yet, so dismissTo would only push).
      // The organization exists now, so this is where a guest from Settings → Become Organizer turns organizer.
      onCta={() => {
        becomeOrganizer();
        if (router.canDismiss()) router.dismissAll();
        router.replace('/(organizer)/(tabs)/home');
      }}
    />
  );
}

export default OrganizationSuccessScreen;

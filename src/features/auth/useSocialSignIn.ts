import { useRouter } from 'expo-router';
import { useState } from 'react';

import { API_ENABLED, errorMessage, hasPendingAuthSteps, isApiError, nextAuthRoute, socialSignInRemote } from '@/api';
import { useToast } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { SocialAuthError } from '@/lib/socialAuth';
import { useAuthStore } from '@/store';

type Provider = 'apple' | 'google';
const NAME: Record<Provider, string> = { apple: 'Apple', google: 'Google' };

/**
 * "Continue with Apple / Google". API mode: native sign-in → /auth/social/* → the remaining auth steps
 * (verify phone, Terms, interests for new accounts). Mock mode: the local demo sign-in.
 * `routeHome` routes a returning user by role.
 */
export function useSocialSignIn(routeHome: (role: 'guest' | 'organizer' | null) => void) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<Provider | null>(null);

  const run = async (provider: Provider) => {
    if (busy) return;
    haptic.medium();
    if (!API_ENABLED) {
      useAuthStore.getState().socialSignIn(provider);
      toast(`Signed in with ${NAME[provider]}`, 'success');
      routeHome(useAuthStore.getState().role);
      return;
    }
    setBusy(provider);
    try {
      const r = await socialSignInRemote(provider);
      if (!r) return; // cancelled
      haptic.success();
      if (hasPendingAuthSteps()) router.replace(nextAuthRoute() as never);
      else routeHome(useAuthStore.getState().role);
    } catch (e) {
      haptic.error();
      if (e instanceof SocialAuthError) toast(e.message, 'error');
      else if (isApiError(e) && (e.code === 'GOOGLE_LOGIN_UNAVAILABLE' || e.code === 'APPLE_LOGIN_UNAVAILABLE'))
        toast(`${NAME[provider]} sign-in isn't enabled on the server yet`, 'error');
      else toast(errorMessage(e, `Could not sign in with ${NAME[provider]}`), 'error');
    } finally {
      setBusy(null);
    }
  };

  return { run, busy };
}

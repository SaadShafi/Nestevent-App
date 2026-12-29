/**
 * Rewrites URLs the OS opens the app with, before expo-router navigates.
 *
 * Stripe: the PaymentSheet uses `nesteventapp://stripe-redirect` as its `returnURL` (3-D Secure / bank
 * authentication in a browser, wallet redirects). That URL is not a screen — routing it opened the
 * "Unmatched route" page in the middle of checkout. Hand it to the Stripe SDK (iOS needs that to finish the
 * authentication) and return `null` so the app stays where it is: the checkout screen that is waiting for
 * the PaymentSheet result.
 */
const STRIPE_REDIRECT = /(^|\/\/|\/)stripe-redirect(\/|\?|#|$)/;

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {
  try {
    if (STRIPE_REDIRECT.test(path)) {
      const url = path.includes('://') ? path : `nesteventapp://${path.replace(/^\/+/, '')}`;
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const stripe = require('@stripe/stripe-react-native') as typeof import('@stripe/stripe-react-native');
        void stripe.handleURLCallback?.(url)?.catch(() => undefined);
      } catch {
        // Stripe SDK not in this build: nothing to hand over.
      }
      return null;
    }
    return path;
  } catch {
    return path;
  }
}

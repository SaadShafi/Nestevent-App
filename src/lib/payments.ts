/**
 * Card payments with the Stripe PaymentSheet (cards, Apple Pay and Google Pay are all "card" on the API).
 *
 * Flow (Postman §8): POST /orders → { clientSecret, publishableKey } → `collectPayment()` → poll the order
 * until the Stripe webhook marks it paid. Nothing here hard-codes keys: the publishable key comes from the
 * order (or GET /payments/config), so payments start working as soon as the backend sets its Stripe keys.
 */
import { Platform } from 'react-native';

export type PaymentOutcome = 'paid' | 'cancelled';

export class PaymentError extends Error {
  constructor(
    message: string,
    readonly code: 'NOT_AVAILABLE' | 'FAILED',
  ) {
    super(message);
  }
}

/** Apple Pay needs a merchant id registered in the Apple developer account (and set in app.json); optional. */
const MERCHANT_ID = (process.env.EXPO_PUBLIC_APPLE_MERCHANT_ID ?? '').trim();

let initializedKey: string | null = null;

type StripeModule = typeof import('@stripe/stripe-react-native');
function stripeModule(): StripeModule {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@stripe/stripe-react-native') as StripeModule;
  } catch {
    throw new PaymentError('Card payments need the latest app build', 'NOT_AVAILABLE');
  }
}

/**
 * Shows the PaymentSheet for a PaymentIntent. Resolves `'paid'` once the card was confirmed (the order is
 * still `pending` until the webhook arrives — poll it), or `'cancelled'` if the user closed the sheet.
 */
export async function collectPayment(opts: {
  clientSecret: string;
  publishableKey: string;
  label?: string;
  email?: string;
  name?: string;
  /** K1: Stripe customer + ephemeral key from the order / deposit → PaymentSheet lists saved cards and offers "save card". */
  customer?: string | null;
  ephemeralKey?: string | null;
}): Promise<PaymentOutcome> {
  const Stripe = stripeModule();
  if (initializedKey !== opts.publishableKey) {
    await Stripe.initStripe({ publishableKey: opts.publishableKey, merchantIdentifier: MERCHANT_ID || undefined, urlScheme: 'nesteventapp' });
    initializedKey = opts.publishableKey;
  }
  const testMode = opts.publishableKey.startsWith('pk_test_');
  const init = await Stripe.initPaymentSheet({
    paymentIntentClientSecret: opts.clientSecret,
    merchantDisplayName: 'Nest',
    returnURL: 'nesteventapp://stripe-redirect',
    defaultBillingDetails: { email: opts.email, name: opts.name },
    ...(opts.customer && opts.ephemeralKey ? { customerId: opts.customer, customerEphemeralKeySecret: opts.ephemeralKey } : {}),
    applePay: Platform.OS === 'ios' && MERCHANT_ID ? { merchantCountryCode: 'US' } : undefined,
    googlePay: Platform.OS === 'android' ? { merchantCountryCode: 'US', testEnv: testMode, currencyCode: 'USD' } : undefined,
    style: 'alwaysDark',
  });
  if (init.error) throw new PaymentError(init.error.message, 'FAILED');
  const res = await Stripe.presentPaymentSheet();
  if (res.error) {
    if (res.error.code === 'Canceled') return 'cancelled';
    throw new PaymentError(res.error.message, 'FAILED');
  }
  return 'paid';
}

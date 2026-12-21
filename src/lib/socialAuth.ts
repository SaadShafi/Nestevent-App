/**
 * Native Apple / Google sign-in. Each returns the provider's ID token for POST /auth/social/{apple|google},
 * or `null` when the user cancels. Throws `SocialAuthError` when the provider can't be used on this build.
 *
 * The native modules are required lazily so Expo Go and the mock build keep working without them.
 */
import { Platform } from 'react-native';

export class SocialAuthError extends Error {
  constructor(
    message: string,
    readonly code: 'NOT_AVAILABLE' | 'NOT_CONFIGURED' | 'FAILED',
  ) {
    super(message);
  }
}

export type AppleResult = { identityToken: string; firstName?: string; lastName?: string };

export async function isAppleSignInAvailable() {
  if (Platform.OS !== 'ios') return false;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Apple = require('expo-apple-authentication') as typeof import('expo-apple-authentication');
    return await Apple.isAvailableAsync();
  } catch {
    return false;
  }
}

export async function signInWithApple(): Promise<AppleResult | null> {
  if (!(await isAppleSignInAvailable())) throw new SocialAuthError('Sign in with Apple is not available on this device', 'NOT_AVAILABLE');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Apple = require('expo-apple-authentication') as typeof import('expo-apple-authentication');
  try {
    const c = await Apple.signInAsync({
      requestedScopes: [Apple.AppleAuthenticationScope.FULL_NAME, Apple.AppleAuthenticationScope.EMAIL],
    });
    if (!c.identityToken) throw new SocialAuthError('Apple did not return an identity token', 'FAILED');
    // Apple only sends the name on the very first sign-in; the backend stores it then.
    return { identityToken: c.identityToken, firstName: c.fullName?.givenName ?? undefined, lastName: c.fullName?.familyName ?? undefined };
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null;
    throw e;
  }
}

/** OAuth client ids from Google Cloud / Firebase (set in .env.local). The web id is what the backend verifies. */
const GOOGLE_WEB_CLIENT_ID = (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '').trim();
const GOOGLE_IOS_CLIENT_ID = (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '').trim();

export const isGoogleSignInConfigured = () =>
  Platform.OS === 'android' ? GOOGLE_WEB_CLIENT_ID.length > 0 : Platform.OS === 'ios' ? GOOGLE_IOS_CLIENT_ID.length > 0 : false;

let googleConfigured = false;

export async function signInWithGoogle(): Promise<string | null> {
  if (!isGoogleSignInConfigured()) throw new SocialAuthError('Google sign-in is not configured yet', 'NOT_CONFIGURED');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const G = require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
  if (!googleConfigured) {
    G.GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID || undefined, iosClientId: GOOGLE_IOS_CLIENT_ID || undefined });
    googleConfigured = true;
  }
  try {
    if (Platform.OS === 'android') await G.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const res = await G.GoogleSignin.signIn();
    if (G.isCancelledResponse(res)) return null;
    if (!G.isSuccessResponse(res) || !res.data.idToken) throw new SocialAuthError('Google did not return an ID token', 'FAILED');
    return res.data.idToken;
  } catch (e) {
    if (G.isErrorWithCode(e) && e.code === G.statusCodes.SIGN_IN_CANCELLED) return null;
    throw e;
  }
}

/** Clears the cached Google account so the next sign-in shows the account picker. Best effort. */
export async function signOutGoogle() {
  if (!googleConfigured) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const G = require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
    await G.GoogleSignin.signOut();
  } catch {
    // Not signed in with Google.
  }
}

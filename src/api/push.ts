/**
 * A8 — push device registration. After sign-in the device token goes to POST /users/me/devices; on sign-out
 * DELETE /users/me/devices/:token runs BEFORE /auth/logout. Everything is best effort: no permission, Expo Go,
 * or a build without Firebase config simply skips registration.
 *
 * The backend sends through FCM (Firebase project `nest-event-app`), so the token must be an FCM token:
 * React Native Firebase messaging gives one on iOS and Android. If that native module isn't in the build,
 * Android falls back to expo-notifications (also FCM, via google-services.json); iOS would only get an APNs
 * token, which FCM can't use, so it is skipped.
 */
import { Platform } from 'react-native';

import { CLIENT_VERSION } from './config';
import { usersApi } from './services/users';
import { currentTokens, getDeviceId } from './session';

let registeredToken: string | null = null;

export async function registerPushDevice() {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;
  if (!currentTokens()) return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return;
    const token = (await firebaseToken()) ?? (Platform.OS === 'android' ? await expoFcmToken(Notifications) : null);
    if (!token || token === registeredToken) return;
    await usersApi.registerDevice(token, Platform.OS, await getDeviceId(), CLIENT_VERSION);
    registeredToken = token;
  } catch {
    // Expo Go, simulator without push, or Firebase not configured.
  }
}

async function firebaseToken(): Promise<string | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require('@react-native-firebase/messaging') as typeof import('@react-native-firebase/messaging');
    const messaging = m.getMessaging();
    if (Platform.OS === 'ios' && !m.isDeviceRegisteredForRemoteMessages(messaging)) await m.registerDeviceForRemoteMessages(messaging);
    return (await m.getToken(messaging)) || null;
  } catch {
    return null; // Not in this build (Expo Go) or Firebase not configured.
  }
}

async function expoFcmToken(Notifications: typeof import('expo-notifications')) {
  const { data } = await Notifications.getDevicePushTokenAsync();
  return typeof data === 'string' ? data : null;
}

/** Stop pushes to this device. Call before /auth/logout (needs the access token). */
export async function unregisterPushDevice() {
  const token = registeredToken;
  registeredToken = null;
  if (!token || !currentTokens()) return;
  await usersApi.removeDevice(token).catch(() => undefined);
}

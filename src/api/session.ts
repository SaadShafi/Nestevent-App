import AsyncStorage from '@react-native-async-storage/async-storage';

import { uid } from '@/lib/format';

/**
 * Token + device id storage. Tokens live in the Keychain / Keystore (`expo-secure-store`); builds without the
 * native module (Expo Go, web) fall back to AsyncStorage. Tokens saved by older builds in AsyncStorage are
 * moved to secure storage on first load.
 */
export type Tokens = { accessToken: string; refreshToken: string; accessExpiresIn?: number; refreshExpiresAt?: string };

const TOKENS_KEY = 'nest.api.tokens';
const DEVICE_KEY = 'nest.api.deviceId';

type KV = { get: (k: string) => Promise<string | null>; set: (k: string, v: string) => Promise<void>; remove: (k: string) => Promise<void> };
const asyncKV: KV = { get: (k) => AsyncStorage.getItem(k), set: (k, v) => AsyncStorage.setItem(k, v), remove: (k) => AsyncStorage.removeItem(k) };
let secureKV: KV | null | undefined;
function secure(): KV | null {
  if (secureKV !== undefined) return secureKV;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const S = require('expo-secure-store') as typeof import('expo-secure-store');
    // Secure-store keys allow only [A-Za-z0-9._-].
    secureKV = { get: (k) => S.getItemAsync(k), set: (k, v) => S.setItemAsync(k, v), remove: (k) => S.deleteItemAsync(k) };
  } catch {
    secureKV = null;
  }
  return secureKV;
}

let memoryTokens: Tokens | null = null;
let loaded = false;
let deviceId: string | null = null;
const listeners = new Set<(t: Tokens | null) => void>();

export async function loadTokens(): Promise<Tokens | null> {
  if (loaded) return memoryTokens;
  try {
    const store = secure();
    let raw = store ? await store.get(TOKENS_KEY).catch(() => null) : null;
    if (!raw) {
      raw = await AsyncStorage.getItem(TOKENS_KEY);
      // Migrate tokens written by builds that stored them in AsyncStorage.
      if (raw && store) {
        await store.set(TOKENS_KEY, raw);
        await AsyncStorage.removeItem(TOKENS_KEY);
      }
    }
    memoryTokens = raw ? (JSON.parse(raw) as Tokens) : null;
  } catch {
    memoryTokens = null;
  }
  loaded = true;
  return memoryTokens;
}

export function currentTokens() {
  return memoryTokens;
}

export async function saveTokens(tokens: Tokens | null) {
  memoryTokens = tokens;
  loaded = true;
  const store = secure() ?? asyncKV;
  try {
    if (tokens) await store.set(TOKENS_KEY, JSON.stringify(tokens));
    else await store.remove(TOKENS_KEY);
  } catch {
    // Secure store unavailable at runtime: keep the session working via AsyncStorage.
    if (tokens) await asyncKV.set(TOKENS_KEY, JSON.stringify(tokens));
    else await asyncKV.remove(TOKENS_KEY);
  }
  listeners.forEach((l) => l(tokens));
}

/** Called with `null` when the session ends (logout, refresh failure, SESSION_REVOKED). */
export function onTokensChange(listener: (t: Tokens | null) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Stable per-install id sent as `X-Device-Id` (door scanner roster, sessions list). */
export async function getDeviceId(): Promise<string> {
  if (deviceId) return deviceId;
  const stored = await AsyncStorage.getItem(DEVICE_KEY);
  deviceId = stored ?? uid('dev');
  if (!stored) await AsyncStorage.setItem(DEVICE_KEY, deviceId);
  return deviceId;
}

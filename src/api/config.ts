import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

/**
 * API configuration.
 *
 * Set `EXPO_PUBLIC_API_URL` (e.g. `http://192.168.1.20:3000/api/v1`) in `.env` to run the app against the
 * Nest backend. Leave it empty to keep the offline mock data (demo builds, Maestro E2E suite).
 */
const RAW_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');

export const API_BASE_URL = RAW_URL;
/** Server root without `/api/v1` — Socket.IO namespace `/realtime`, `/health`, `/e/:slug`. */
export const API_HOST = RAW_URL.replace(/\/api\/v\d+$/, '');
/**
 * Socket.IO namespace URL (chat, notifications, scanner). Connect with `io(SOCKET_URL, { auth: { token }, transports: ['websocket'] })`.
 * Set `EXPO_PUBLIC_SOCKET_URL`, or it defaults to `<API host>/realtime`.
 */
export const SOCKET_URL = ((process.env.EXPO_PUBLIC_SOCKET_URL ?? '').trim() || (API_HOST ? `${API_HOST}/realtime` : '')).replace(/\/+$/, '');
/** True when the app talks to the real backend instead of mock data. */
export const API_ENABLED = RAW_URL.length > 0;

export const CLIENT_PLATFORM: 'ios' | 'android' | 'web' = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
export const CLIENT_VERSION = Constants.expoConfig?.version ?? '1.0.0';
/** X16: sent as `X-Device-Name` so Settings → Sessions can say "iPhone 17 Pro" instead of a user agent. */
export const DEVICE_NAME = (Device.deviceName || Device.modelName || (Platform.OS === 'ios' ? 'iPhone' : 'Android phone')).slice(0, 80);

/** Request timeout. The backend targets < 1 s (FS §5.1); give slow mobile networks room. */
export const REQUEST_TIMEOUT_MS = 20_000;

/**
 * Form validation lives on the server in API mode: forms are sent as typed and the API's VALIDATION_ERROR messages
 * are shown under the fields (`serverFieldErrors`). Mock mode has no server, so the app checks the forms itself.
 */
export const CLIENT_VALIDATION = !API_ENABLED;

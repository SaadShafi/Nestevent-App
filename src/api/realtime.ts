/**
 * Socket.IO realtime client for the `/realtime` namespace (chat, notifications, presence, door scanner).
 *
 * One shared socket. It connects while a session exists and the app is in the foreground, re-reads the access
 * token on every (re)connect, and disconnects on sign-out. Screens subscribe with `onRealtime(event, handler)`
 * and send with `emitRealtime(event, payload)` (resolves with the server's ack `data`, rejects on `ok: false`).
 */
import { AppState } from 'react-native';
import { io, type Socket } from 'socket.io-client';

import { API_ENABLED, SOCKET_URL } from './config';
import { ApiError } from './errors';
import { currentTokens, onTokensChange } from './session';

/** Server → client events (Postman guide §10). */
export type RealtimeEvent =
  | 'connected'
  | 'notification:new'
  | 'notification:unread-count'
  | 'message:new'
  | 'conversation:updated'
  | 'message:read'
  | 'typing'
  | 'presence:update'
  | 'scan:update'
  | 'error';

type Ack<T> = { ok: true; data?: T } | { ok: false; error?: { code: string; message: string } };

let socket: Socket | null = null;
const handlers = new Map<string, Set<(payload: unknown) => void>>();
const statusListeners = new Set<(connected: boolean) => void>();

function attachHandlers(s: Socket) {
  handlers.forEach((set, event) => set.forEach((h) => s.on(event, h)));
}

function ensureSocket() {
  if (!API_ENABLED || !SOCKET_URL || socket) return socket;
  socket = io(SOCKET_URL, {
    transports: ['websocket'],
    autoConnect: false,
    // Called on every (re)connect, so a refreshed access token is always used.
    auth: (cb) => cb({ token: currentTokens()?.accessToken ?? '' }),
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 15000,
  });
  socket.on('connect', () => statusListeners.forEach((l) => l(true)));
  socket.on('disconnect', () => statusListeners.forEach((l) => l(false)));
  // ACCOUNT_SUSPENDED / SESSION_REVOKED / ACCOUNT_DELETED: the server disconnects us; don't loop reconnecting.
  socket.on('error', (e: { code?: string }) => {
    if (e?.code && ['ACCOUNT_SUSPENDED', 'SESSION_REVOKED', 'ACCOUNT_DELETED'].includes(e.code)) socket?.disconnect();
  });
  attachHandlers(socket);
  return socket;
}

export function connectRealtime() {
  if (!currentTokens()) return;
  const s = ensureSocket();
  if (s && !s.connected) s.connect();
}

export function disconnectRealtime() {
  socket?.disconnect();
}

export const isRealtimeConnected = () => !!socket?.connected;

/** Subscribe to a server event. Returns an unsubscribe function. Safe to call before the socket exists. */
export function onRealtime<T = unknown>(event: RealtimeEvent, handler: (payload: T) => void) {
  const h = handler as (p: unknown) => void;
  let set = handlers.get(event);
  if (!set) handlers.set(event, (set = new Set()));
  set.add(h);
  socket?.on(event, h);
  return () => {
    set?.delete(h);
    socket?.off(event, h);
  };
}

export function onRealtimeStatus(listener: (connected: boolean) => void) {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

/** Emit with an ack. Rejects with an ApiError when the server answers `ok: false` or doesn't answer in time. */
export function emitRealtime<T = unknown>(event: string, payload?: unknown, timeoutMs = 10_000): Promise<T> {
  const s = ensureSocket();
  if (!s?.connected) return Promise.reject(new ApiError({ code: 'REALTIME_OFFLINE', message: 'Not connected', status: 0 }));
  return new Promise<T>((resolve, reject) => {
    s.timeout(timeoutMs).emit(event, payload ?? {}, (err: Error | null, ack: Ack<T>) => {
      if (err) return reject(new ApiError({ code: 'REALTIME_TIMEOUT', message: 'The server did not respond', status: 0 }));
      if (ack?.ok) return resolve(ack.data as T);
      reject(new ApiError({ code: ack?.error?.code ?? 'REALTIME_ERROR', message: ack?.error?.message ?? 'Request failed', status: 0 }));
    });
  });
}

// Lifecycle: follow the session and the app state.
if (API_ENABLED) {
  onTokensChange((t) => {
    if (!t) {
      disconnectRealtime();
      return;
    }
    // A refreshed token: reconnect so the server sees the new one.
    if (socket?.connected) socket.disconnect().connect();
    else connectRealtime();
  });
  AppState.addEventListener('change', (state) => {
    if (state === 'active') connectRealtime();
    else if (state === 'background') disconnectRealtime();
  });
}

import { API_BASE_URL, API_ENABLED, CLIENT_PLATFORM, CLIENT_VERSION, DEVICE_NAME, REQUEST_TIMEOUT_MS } from './config';
import { ApiError, NETWORK_ERROR, TIMEOUT } from './errors';
import { currentTokens, getDeviceId, loadTokens, saveTokens, type Tokens } from './session';

export type Query = Record<string, string | number | boolean | null | undefined>;

export type PagePagination = { page: number; limit: number; total: number; totalPages: number };
export type CursorPagination = { nextCursor: string | null; limit: number; unreadCount?: number };
export type Paged<T> = { data: T[]; pagination: PagePagination };
export type Cursored<T> = { data: T[]; pagination: CursorPagination };

type RequestOptions = {
  query?: Query;
  body?: unknown;
  /** `user` (default): send the access token when we have one. `none`: public route, never send it. */
  auth?: 'user' | 'none';
  /** Required by the API on money-creating calls (orders, door sales, boosts, withdrawals, deposits). */
  idempotencyKey?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
};

type Envelope<T> = { success: true; data: T; pagination?: unknown } | { success: false; error: { code: string; message: string; details?: unknown; requestId?: string } };

/** RFC-4122 v4 id for `Idempotency-Key`. Create one per user action; reuse it when retrying that same action. */
export function newIdempotencyKey(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

const updateListeners = new Set<(minVersion?: string) => void>();
/** Fired on 426 CLIENT_UPDATE_REQUIRED so the app can show a "please update" screen. */
export function onClientUpdateRequired(listener: (minVersion?: string) => void) {
  updateListeners.add(listener);
  return () => {
    updateListeners.delete(listener);
  };
}

function buildUrl(path: string, query?: Query) {
  const url = `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
  if (!query) return url;
  const qs = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return qs ? `${url}?${qs}` : url;
}

// Single-flight refresh: concurrent 401s share one /auth/refresh call. Refresh tokens rotate — reusing an
// old one revokes the whole session — so only one request may ever spend it.
let refreshing: Promise<Tokens | null> | null = null;

/** 401 codes that end the session for good: refreshing cannot help, the user has to sign in again. */
const SESSION_DEAD = new Set(['SESSION_REVOKED', 'REFRESH_TOKEN_REUSED', 'INVALID_REFRESH_TOKEN', 'ACCOUNT_DELETED', 'ACCOUNT_UNAVAILABLE']);

/**
 * Rotate the refresh token. Only a definitive answer from /auth/refresh (401/403) ends the session; a network
 * error, a timeout or a 5xx/429 keeps the tokens, so a slow or busy server never signs the user out.
 */
async function refreshTokens(): Promise<Tokens | null> {
  if (!refreshing) {
    refreshing = (async () => {
      const tokens = currentTokens() ?? (await loadTokens());
      if (!tokens?.refreshToken) return null;
      try {
        const next = await raw<Tokens>('POST', '/auth/refresh', {
          auth: 'none',
          body: { refreshToken: tokens.refreshToken, deviceId: await getDeviceId() },
        });
        await saveTokens(next.data);
        return next.data;
      } catch (e) {
        const status = (e as ApiError)?.status;
        if (status === 401 || status === 403) await saveTokens(null);
        return null;
      }
    })().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

async function raw<T>(method: string, path: string, opts: RequestOptions = {}, retried = false, netRetried = false): Promise<{ data: T; pagination?: unknown }> {
  if (!API_ENABLED) throw new ApiError({ code: 'API_DISABLED', message: 'The Nest API is not configured', status: 0 });

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Client-Platform': CLIENT_PLATFORM,
    'X-Client-Version': CLIENT_VERSION,
    'X-Device-Id': await getDeviceId(),
    'X-Device-Name': DEVICE_NAME,
    ...opts.headers,
  };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  let sentAccess: string | undefined;
  if (opts.auth !== 'none') {
    // Wait for a refresh in flight so this call doesn't go out with the access token being replaced.
    if (refreshing) await refreshing.catch(() => null);
    const tokens = currentTokens() ?? (await loadTokens());
    sentAccess = tokens?.accessToken;
    if (sentAccess) headers.Authorization = `Bearer ${sentAccess}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  opts.signal?.addEventListener('abort', () => controller.abort());

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
  } catch (e) {
    const aborted = (e as { name?: string })?.name === 'AbortError';
    // A dropped connection on a read (radio waking up, server keep-alive reset) is retried once before the
    // user sees "No connection". Writes are never replayed here: they may have reached the server.
    if (!aborted && !netRetried && method === 'GET' && !opts.signal?.aborted) {
      clearTimeout(timer);
      await new Promise((r) => setTimeout(r, 400));
      return raw<T>(method, path, opts, retried, true);
    }
    throw new ApiError({
      code: aborted ? TIMEOUT : NETWORK_ERROR,
      message: aborted ? 'Request timed out' : 'Network request failed',
      status: 0,
    });
  } finally {
    clearTimeout(timer);
  }

  let json: Envelope<T> | null = null;
  const text = await res.text();
  if (text) {
    try {
      json = JSON.parse(text) as Envelope<T>;
    } catch {
      json = null;
    }
  }

  if (res.ok && json && json.success) return { data: json.data, pagination: json.pagination };

  const err =
    json && !json.success
      ? json.error
      : { code: res.ok ? 'BAD_RESPONSE' : 'INTERNAL_ERROR', message: res.ok ? 'Unexpected server response' : `HTTP ${res.status}` };

  // An expired access token comes back as 401 INVALID_TOKEN (UNAUTHORIZED when none was sent): refresh once and
  // replay. This used to sign the user out every 15 minutes ("Authentication required" on Create Organization,
  // logouts while buying tickets). Only revoked / reused sessions and deleted accounts end the session.
  if (res.status === 401 && opts.auth !== 'none' && !retried && !SESSION_DEAD.has(err.code)) {
    const latest = currentTokens();
    // Another call already rotated the tokens after this one was sent: replay with the new access token.
    if (latest?.accessToken && latest.accessToken !== sentAccess) return raw<T>(method, path, opts, true, netRetried);
    const next = await refreshTokens();
    if (next) return raw<T>(method, path, opts, true, netRetried);
  }
  if (res.status === 401 && opts.auth !== 'none' && SESSION_DEAD.has(err.code)) {
    await saveTokens(null);
  }
  if (res.status === 426) {
    const min = (err.details as { minVersion?: string } | undefined)?.minVersion;
    updateListeners.forEach((l) => l(min));
  }

  throw new ApiError({ code: err.code, message: err.message, status: res.status, details: err.details, requestId: err.requestId });
}

export const api = {
  /** Plain object responses. */
  get: async <T>(path: string, opts?: RequestOptions) => (await raw<T>('GET', path, opts)).data,
  post: async <T>(path: string, body?: unknown, opts?: RequestOptions) => (await raw<T>('POST', path, { ...opts, body })).data,
  put: async <T>(path: string, body?: unknown, opts?: RequestOptions) => (await raw<T>('PUT', path, { ...opts, body })).data,
  patch: async <T>(path: string, body?: unknown, opts?: RequestOptions) => (await raw<T>('PATCH', path, { ...opts, body })).data,
  delete: async <T>(path: string, body?: unknown, opts?: RequestOptions) => (await raw<T>('DELETE', path, { ...opts, body })).data,
  /** `page` / `limit` lists. */
  page: async <T>(path: string, query?: Query, opts?: RequestOptions): Promise<Paged<T>> => {
    const r = await raw<T[]>('GET', path, { ...opts, query });
    return { data: r.data, pagination: (r.pagination as PagePagination) ?? { page: 1, limit: r.data.length, total: r.data.length, totalPages: 1 } };
  },
  /** `cursor` / `limit` lists (feeds, chat, notifications). */
  cursor: async <T>(path: string, query?: Query, opts?: RequestOptions): Promise<Cursored<T>> => {
    const r = await raw<T[]>('GET', path, { ...opts, query });
    return { data: r.data, pagination: (r.pagination as CursorPagination) ?? { nextCursor: null, limit: r.data.length } };
  },
  /** Non-JSON downloads (e.g. `analytics/export.csv`). Errors still arrive as the JSON envelope. */
  text: async (path: string, query?: Query): Promise<string> => {
    if (!API_ENABLED) throw new ApiError({ code: 'API_DISABLED', message: 'The Nest API is not configured', status: 0 });
    const send = async () => {
      const tokens = currentTokens() ?? (await loadTokens());
      return fetch(buildUrl(path, query), {
        headers: {
          Accept: 'text/csv, application/json',
          'X-Client-Platform': CLIENT_PLATFORM,
          'X-Client-Version': CLIENT_VERSION,
          'X-Device-Id': await getDeviceId(),
          ...(tokens?.accessToken ? { Authorization: `Bearer ${tokens.accessToken}` } : {}),
        },
      });
    };
    let res = await send();
    if (res.status === 401 && (await refreshTokens())) res = await send();
    const body = await res.text();
    if (res.ok) return body;
    let err: { code?: string; message?: string; details?: unknown } = {};
    try {
      err = (JSON.parse(body) as { error?: typeof err }).error ?? {};
    } catch {}
    throw new ApiError({ code: err.code ?? 'INTERNAL_ERROR', message: err.message ?? `HTTP ${res.status}`, status: res.status, details: err.details });
  },
};

/**
 * Upload a local file (`file://` uri from the image / document picker) to a presigned S3 URL.
 * The API only signs uploads; the bytes go straight to storage (Postman guide §6).
 */
export async function putToPresignedUrl(uploadUrl: string, fileUri: string, headers: Record<string, string>) {
  const blob = await (await fetch(fileUri)).blob();
  const res = await fetch(uploadUrl, { method: 'PUT', headers, body: blob });
  if (!res.ok) throw new ApiError({ code: 'UPLOAD_FAILED', message: `Upload failed (${res.status})`, status: res.status });
}

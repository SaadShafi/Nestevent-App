/** Error envelope: `{ success:false, error:{ code, message, details, requestId } }`. Branch on `code`, never on `message`. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(args: { code: string; message: string; status: number; details?: unknown; requestId?: string }) {
    super(args.message);
    this.name = 'ApiError';
    this.code = args.code;
    this.status = args.status;
    this.details = args.details;
    this.requestId = args.requestId;
  }

  /** Field messages of a 400 VALIDATION_ERROR (or WEAK_PASSWORD `details.failures`). */
  get fieldMessages(): string[] {
    const d = this.details as unknown;
    if (Array.isArray(d)) return d.map(String);
    if (d && typeof d === 'object' && Array.isArray((d as { failures?: unknown }).failures)) {
      return ((d as { failures: unknown[] }).failures).map(String);
    }
    return [];
  }
}

export const NETWORK_ERROR = 'NETWORK_ERROR';
export const TIMEOUT = 'TIMEOUT';

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;

/** User-facing message for any thrown value. */
export function errorMessage(e: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (isApiError(e)) {
    if (e.code === NETWORK_ERROR) return 'No connection. Check your internet and try again.';
    if (e.code === TIMEOUT) return 'The server took too long to respond. Please try again.';
    const fields = e.fieldMessages;
    if (e.code === 'VALIDATION_ERROR' && fields.length) return fields.map((f) => parseFieldMessage(f)?.message ?? f).filter((m, i, all) => all.indexOf(m) === i).slice(0, 3).join('\n');
    if (e.code === 'WEAK_PASSWORD' && fields.length) return fields.join('\n');
    return e.message || fallback;
  }
  if (e instanceof Error && e.message) return e.message;
  return fallback;
}

/**
 * Server-side validation: the app sends forms as typed and shows the API's messages. class-validator details look
 * like `"firstName must be longer than or equal to 2 characters"` / `"location.city should not be empty"`; these
 * helpers turn them into readable per-field messages ("First name must be at least 2 characters").
 */
const RULES: [RegExp, string][] = [
  [/ must be longer than or equal to (\d+) characters?/, ' must be at least $1 characters'],
  [/ must be shorter than or equal to (\d+) characters?/, ' must be at most $1 characters'],
  [/ must not be less than (\S+)/, ' must be at least $1'],
  [/ must not be greater than (\S+)/, ' must be at most $1'],
  [/ should not be empty/, ' is required'],
  [/ must be an email/, ' must be a valid email address'],
  [/ must be a valid phone number/, ' must be a valid phone number'],
  [/ must be a URL address/, ' must be a valid link'],
  [/ must be a valid ISO 8601 date string/, ' must be a valid date'],
  [/ must be one of the following values: .*/, ' has an invalid value'],
];
/** Rules that only repeat a more specific message for the same field ("must be a string" after a length rule). */
const GENERIC = / must be (a string|a number|an integer|a boolean|an array|an object)( conforming.*)?$/;

const humanizeField = (path: string) => {
  const last = path.split('.').filter((p) => !/^\d+$/.test(p)).pop() ?? path;
  const words = last.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** One server detail → `{ path, message }` (message already readable). */
export function parseFieldMessage(detail: string): { path: string; message: string } | null {
  const m = /^([A-Za-z_][\w.[\]]*) (must|should|has|is|each) (.*)$/.exec(detail.trim());
  if (!m) return null;
  const path = m[1]!.replace(/\[(\d+)\]/g, '.$1');
  let rest = ` ${m[2]} ${m[3]}`;
  for (const [re, to] of RULES) rest = rest.replace(re, to);
  return { path, message: `${humanizeField(path)}${rest}` };
}

/**
 * Per-field messages from a VALIDATION_ERROR (or WEAK_PASSWORD) for a form. `map` renames server paths to form keys
 * (`{ 'location.city': 'city' }`); otherwise the last path segment is used (`firstName`). Messages that don't belong
 * to a form field come back in `other` — show them as a toast. Not a validation error → `{}` and `other` = errorMessage.
 */
export function serverFieldErrors<K extends string = string>(
  e: unknown,
  map: Partial<Record<string, K>> = {},
  fallback?: string,
  /** The form's field keys: messages for other fields go to `other` so nothing is silently dropped. */
  known?: readonly K[],
): { fields: Partial<Record<K, string>>; other?: string } {
  if (!isApiError(e) || (e.code !== 'VALIDATION_ERROR' && e.code !== 'WEAK_PASSWORD')) return { fields: {}, other: errorMessage(e, fallback) };
  const fields: Partial<Record<K, string>> = {};
  const generic: Partial<Record<K, string>> = {};
  const unmatched: string[] = [];
  if (e.code === 'WEAK_PASSWORD') {
    const key = (map.password ?? map.newPassword ?? 'password') as K;
    const msg = e.fieldMessages.join('\n') || e.message;
    if (known && !known.includes(key)) return { fields, other: msg };
    fields[key] = msg;
    return { fields };
  }
  for (const d of e.fieldMessages) {
    const p = parseFieldMessage(d);
    if (!p) {
      unmatched.push(d);
      continue;
    }
    const key = (map[p.path] ?? map[p.path.split('.').pop() ?? ''] ?? p.path.split('.').pop()) as K;
    const bucket = GENERIC.test(d) ? generic : fields;
    if (!bucket[key]) bucket[key] = p.message;
  }
  for (const k of Object.keys(generic) as K[]) if (!fields[k]) fields[k] = generic[k];
  if (known) {
    for (const k of Object.keys(fields) as K[]) {
      if (!known.includes(k)) {
        unmatched.push(fields[k]!);
        delete fields[k];
      }
    }
  }
  const other = unmatched.length ? unmatched.join('\n') : Object.keys(fields).length ? undefined : e.message;
  return { fields, other };
}

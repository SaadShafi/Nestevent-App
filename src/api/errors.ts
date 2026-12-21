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
    if (e.code === 'VALIDATION_ERROR' && fields.length) return fields[0]!;
    if (e.code === 'WEAK_PASSWORD' && fields.length) return fields.join('\n');
    return e.message || fallback;
  }
  if (e instanceof Error && e.message) return e.message;
  return fallback;
}

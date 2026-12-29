import { api, newIdempotencyKey, type Query } from '../client';
import { eventAccessHeaders } from './events';
import type { CreateOrderInput, CreateOrderResultDto, OrderDto, QuoteDto, RefundDto, TicketDto, TransferResultDto } from '../types';

type Access = Parameters<typeof eventAccessHeaders>[0];

/** T3: send the code (labels are rejected); display text is `GET /meta/contract → labels.refundReasons`. */
export type RefundReason = NonNullable<import('../types').Schema<'RefundRequestDto'>['reason']>;

export const ordersApi = {
  quote: (body: Pick<CreateOrderInput, 'eventId' | 'lines' | 'promoCode'>, access?: Access) =>
    api.post<QuoteDto>('/orders/quote', body, { headers: eventAccessHeaders(access) }),
  /**
   * Reserves inventory for the hold window (10 min) and returns the Stripe `clientSecret`. Pass the SAME
   * idempotency key when retrying one tap of "Place Order" after a network error.
   */
  create: (body: CreateOrderInput, idempotencyKey = newIdempotencyKey(), access?: Access) =>
    api.post<CreateOrderResultDto>('/orders', { paymentMethod: 'card', ...body }, { idempotencyKey, headers: eventAccessHeaders(access) }),
  rsvp: (eventId: string, contact?: CreateOrderInput['contact'], access?: Access, trackingRef?: string) =>
    api.post<CreateOrderResultDto>('/orders/rsvp', { eventId, contact, trackingRef }, { headers: eventAccessHeaders(access) }),
  get: (id: string) => api.get<OrderDto>(`/orders/${id}`),
  /** The Stripe webhook marks orders paid — poll until `status === 'paid'` (≈1–2 s, up to ~60 s). */
  waitUntilPaid: async (id: string, { intervalMs = 1500, timeoutMs = 60_000, isCancelled }: { intervalMs?: number; timeoutMs?: number; isCancelled?: () => boolean } = {}) => {
    const until = Date.now() + timeoutMs;
    for (;;) {
      const o = await api.get<OrderDto>(`/orders/${id}`);
      // `isCancelled`: the screen that started polling is gone — stop instead of polling for up to a minute.
      if (o.status !== 'pending' || Date.now() > until || isCancelled?.()) return o;
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  },
  cancel: (id: string) => api.post(`/orders/${id}/cancel`),
  mine: (q: { scope?: 'upcoming' | 'past' | 'all'; page?: number; limit?: number } = {}) => api.page<OrderDto>('/orders/me', q),
  /** `reason` is a code (`RefundReason`); free text goes in `note` (≤ 500 chars). */
  requestRefund: (id: string, reason: RefundReason, note?: string) => api.post<OrderDto>(`/orders/${id}/refund-request`, { reason, note: note || undefined }),
  answerFile: (id: string, questionId: string) => api.get<{ url: string; expiresAt: string; fileName: string }>(`/orders/${id}/answers/${questionId}/file`),
};

export const ticketsApi = {
  mine: (q: { scope?: 'upcoming' | 'past' | 'all'; page?: number; limit?: number } = {}) => api.page<TicketDto>('/tickets/me', { limit: 100, ...q }),
  get: (id: string) => api.get<TicketDto>(`/tickets/${id}`),
  /** T2: returns `{ok, recipient, ticketId, transferredAt}` — not a ticket. */
  transfer: (id: string, body: { userId?: string; email?: string; phone?: string }) => api.post<TransferResultDto>(`/tickets/${id}/transfer`, body),
};

/** Host / organizer side of orders (Owner + Event Manager). */
export const hostOrdersApi = {
  list: (orgId: string, q: Query = {}) => api.page<OrderDto>(`/organizations/${orgId}/orders`, q),
  refundRequests: (orgId: string, q: Query = {}) => api.page<OrderDto>(`/organizations/${orgId}/refund-requests`, q),
  get: (id: string) => api.get<OrderDto>(`/host/orders/${id}`),
  refunds: (id: string) => api.get<{ captured: number; committed: number; remaining: number; refunds: RefundDto[] }>(`/host/orders/${id}/refunds`),
  approveRefund: (id: string, body: { ticketIds?: string[]; amount?: number; note?: string } = {}) => api.post<OrderDto>(`/host/orders/${id}/refund/approve`, body),
  declineRefund: (id: string, note?: string) => api.post<OrderDto>(`/host/orders/${id}/refund/decline`, note ? { note } : {}),
  answerFile: (id: string, questionId: string) => api.get<{ url: string; expiresAt: string; fileName: string }>(`/host/orders/${id}/answers/${questionId}/file`),
  complimentary: (eventId: string, body: { ticketTypeId: string; qty: number; userId?: string; email?: string; phone?: string }) =>
    api.post<OrderDto>(`/events/${eventId}/complimentary`, body),
  eventTickets: (eventId: string, q: { tab?: 'all' | 'scanned' | 'not_scanned' | 'guest_list'; q?: string; page?: number; limit?: number } = {}) =>
    api.page<TicketDto>(`/events/${eventId}/tickets`, q),
};

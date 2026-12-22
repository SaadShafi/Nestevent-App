import { api, newIdempotencyKey, type Query } from '../client';
import type { DoorSaleDto, DoorSaleOrderDto, ScanResultDto, ScanStatsDto, TicketDto } from '../types';

export const scanningApi = {
  /** Send the QR content verbatim (`NEST2|…`). */
  scan: (eventId: string, code: string) => api.post<ScanResultDto>(`/events/${eventId}/scan`, { code }),
  /** D2: `{total, scanned, remaining}`. */
  stats: (eventId: string) => api.get<ScanStatsDto>(`/events/${eventId}/scan/stats`),
  undo: (eventId: string, ticketId: string) => api.post<TicketDto>(`/events/${eventId}/scan/undo/${ticketId}`),
  // EVT-09 offline scanning
  devices: (eventId: string) => api.get<Record<string, unknown>[]>(`/events/${eventId}/scan/devices`),
  registerDevice: (eventId: string, deviceId: string, name: string) =>
    api.post<{ deviceId: string; deviceKey: string; authorizedUntil: string; encryption: Record<string, unknown> }>(`/events/${eventId}/scan/devices`, { deviceId, name }),
  revokeDevice: (eventId: string, deviceId: string) => api.delete(`/events/${eventId}/scan/devices/${deviceId}`),
  /** Encrypted roster (AES-256-GCM, key = HKDF(deviceKey)). Decryption is NOT implemented yet — see API_GAPS.md. */
  roster: (eventId: string) => api.get<Record<string, unknown>>(`/events/${eventId}/scan/roster`),
  sync: (eventId: string, deviceId: string, scans: { scanId: string; code: string; scannedAt: string; sequence: number }[]) =>
    api.post<{ results: { scanId: string; outcome: string; ticketId?: string; reason?: string }[]; accepted: number; syncAt: string }>(`/events/${eventId}/scan/sync`, {
      deviceId,
      scans,
    }),
  conflicts: (eventId: string, q: Query = {}) => api.page<Record<string, unknown>>(`/events/${eventId}/scan/conflicts`, q),
};

export const doorSalesApi = {
  /** Face value + enabled custom charges (no platform/processing fee, no tax). */
  quote: (eventId: string, lines: { ticketTypeId: string; qty: number }[]) =>
    api.post<{ subtotal: number; customFeesTotal: number; total: number; currency: 'USD' }>(`/events/${eventId}/door-sales/quote`, { lines }),
  /** EVT-08: `amountCollected` must equal the quoted total; card needs the terminal `receiptReference`. */
  sell: (
    eventId: string,
    body: {
      lines: { ticketTypeId: string; qty: number }[];
      tender: 'cash' | 'card';
      amountCollected: number;
      receiptReference?: string;
      buyer?: { name?: string; email?: string; phone?: string };
      deviceId?: string;
    },
    idempotencyKey = newIdempotencyKey(),
  ) => api.post<DoorSaleDto>(`/events/${eventId}/door-sales`, body, { idempotencyKey }),
  summary: (eventId: string) => api.get<Record<string, unknown>>(`/events/${eventId}/sales-summary`),
  /** X5: past door sales (paged; filter by tender, operator or buyer text). */
  list: (eventId: string, q: { page?: number; limit?: number; tender?: 'cash' | 'card'; operatorId?: string; q?: string } = {}) =>
    api.page<DoorSaleOrderDto>(`/events/${eventId}/door-sales`, q),
};

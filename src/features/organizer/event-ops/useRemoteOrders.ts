import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { API_ENABLED, errorMessage, hostOrdersApi, mapHostTicket, mapOrder } from '@/api';
import type { OrderDto, TicketDto } from '@/api/types';
import type { Order, Ticket } from '@/data/types';

const PAGE_SIZE = 20;

/** One host order row: the mapped order plus the server's scan / guest-list facts. */
export type RemoteOrder = { order: Order; scannedCount: number; guestList: boolean };

function toRow(o: OrderDto, guestOrderIds: Set<string>, guestTypeIds: Set<string>): RemoteOrder {
  const order = mapOrder(o);
  if (!order.buyerName) order.buyerName = o.source === 'door' ? 'Door sale' : o.buyer?.email || 'Guest';
  return {
    order,
    scannedCount: o.scannedCount ?? 0,
    guestList: guestOrderIds.has(o.id) || o.lines.some((l) => guestTypeIds.has(l.ticketTypeId)),
  };
}

/**
 * API mode: an event's orders (GET /organizations/:orgId/orders?eventId=, paged) plus its tickets
 * (GET /events/:id/tickets) for scan times and guest-list flags. Mock mode: does nothing.
 */
export function useRemoteOrders(eventId: string | undefined, orgId: string | undefined, guestTypeIds: Set<string>) {
  const [rows, setRows] = useState<RemoteOrder[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(API_ENABLED);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string>();
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const guestOrderIds = useRef(new Set<string>());
  const guestTypesRef = useRef(guestTypeIds);
  guestTypesRef.current = guestTypeIds;

  const reload = useCallback(async () => {
    if (!API_ENABLED || !eventId || !orgId) return;
    setLoading(true);
    try {
      const [orders, ticketPage] = await Promise.all([
        hostOrdersApi.list(orgId, { eventId, page: 1, limit: PAGE_SIZE }),
        hostOrdersApi.eventTickets(eventId, { tab: 'all', limit: 100 }).catch(() => null),
      ]);
      const raw: TicketDto[] = ticketPage?.data ?? [];
      guestOrderIds.current = new Set(raw.filter((t) => t.isGuestList).map((t) => t.orderId));
      setTickets(raw.map(mapHostTicket));
      setRows(orders.data.map((o) => toRow(o, guestOrderIds.current, guestTypesRef.current)));
      setPage(1);
      setHasMore(orders.pagination.page < orders.pagination.totalPages);
      setError(undefined);
    } catch (e) {
      setError(errorMessage(e, 'Could not load orders'));
    } finally {
      setLoading(false);
    }
  }, [eventId, orgId]);

  const loadMore = useCallback(async () => {
    if (!API_ENABLED || !eventId || !orgId || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const next = page + 1;
      const res = await hostOrdersApi.list(orgId, { eventId, page: next, limit: PAGE_SIZE });
      setRows((r) => {
        const seen = new Set(r.map((x) => x.order.id));
        return [...r, ...res.data.filter((o) => !seen.has(o.id)).map((o) => toRow(o, guestOrderIds.current, guestTypesRef.current))];
      });
      setPage(next);
      setHasMore(res.pagination.page < res.pagination.totalPages);
    } catch (e) {
      setError(errorMessage(e, 'Could not load more orders'));
    } finally {
      setLoadingMore(false);
    }
  }, [eventId, orgId, page, hasMore, loadingMore]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  /** One order's tickets: GET /host/orders/:id (includes `tickets`), else the event ticket list filtered by order. */
  const orderTickets = useCallback(
    async (orderId: string): Promise<Ticket[]> => {
      try {
        const detail = (await hostOrdersApi.get(orderId)) as OrderDto & { tickets?: TicketDto[] };
        if (detail.tickets?.length) return detail.tickets.map(mapHostTicket);
      } catch {
        // Fall back to the tickets already loaded for the event.
      }
      return tickets.filter((t) => t.orderId === orderId);
    },
    [tickets],
  );

  return { enabled: API_ENABLED, rows, tickets, loading, loadingMore, error, hasMore, reload, loadMore, orderTickets };
}

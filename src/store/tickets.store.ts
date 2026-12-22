import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { API_ENABLED } from '@/api/config';
import { ORDERS, ORGANIZER_TICKETS, TICKETS } from '@/data/mock';
import type { Order, RsvpEntry, Ticket } from '@/data/types';
import { zustandStorage } from '@/lib/storage';
import { ticketValidity, validityState, validityWindow } from '@/lib/ticketing';
import { useEventsStore } from './events.store';
import { uid } from '@/lib/format';

type TicketsState = {
  /** Tickets owned by the current user (guest side). */
  myTickets: Ticket[];
  /** Orders + tickets sold by the organizer (organizer side). */
  orders: Order[];
  soldTickets: Ticket[];

  purchase: (args: {
    eventId: string;
    lines: { ticketTypeId: string; ticketTypeName: string; qty: number; price: number }[];
    holderName: string;
    holderAvatar?: string;
    total: number;
    tax: number;
    subtotal?: number;
    fees?: number;
    answers?: Order['answers'];
    termsAccepted?: boolean;
  }) => Order;
  scanTicket: (qrValue: string) => { ok: boolean; ticket?: Ticket; reason?: string };
  markScanned: (ticketId: string) => void;
  sendComplimentary: (args: { eventId: string; ticketTypeId: string; ticketTypeName: string; qty: number; recipientName: string; recipientAvatar: string }) => void;
  /** Door Sales: sell tickets in person. One ticket per ticket type; returns the issued tickets. */
  sellAtDoor: (args: {
    eventId: string;
    lines: { ticketTypeId: string; ticketTypeName: string; qty: number; price: number }[];
    payment: 'cash' | 'card';
  }) => Ticket[];
  resolveRefund: (orderId: string, action: 'approve' | 'decline') => void;
  /**
   * Guest "Request Refund": marks the order Under Review. Tickets bought before orders were stored
   * (mock data) get an order rebuilt from their tickets. Returns the updated order.
   */
  requestRefund: (orderId: string, reason: string, details?: string) => Order | undefined;

  /** Event id → the current user's RSVP (RSVP events). */
  rsvps: Record<string, RsvpEntry>;
  rsvp: (eventId: string, entry: Omit<RsvpEntry, 'at'>) => void;
  cancelRsvp: (eventId: string) => void;
  /** Password-protected events the user has unlocked with the event password. */
  unlockedEvents: string[];
  unlockEvent: (eventId: string) => void;
};

export const useTicketsStore = create<TicketsState>()(
  persist(
    (set, get) => ({
      // API mode: GET /tickets/me + /orders/me fill these (hydrateMyTickets) — never seed mock ones.
      myTickets: API_ENABLED ? [] : TICKETS,
      orders: API_ENABLED ? [] : ORDERS,
      // API mode: organizer screens load sold tickets from the server — never seed mock ones.
      soldTickets: API_ENABLED ? [] : ORGANIZER_TICKETS,

      purchase: ({ eventId, lines, holderName, holderAvatar, total, tax, subtotal, fees, answers, termsAccepted }) => {
        const orderId = uid('o');
        const now = new Date().toISOString();
        const tickets: Ticket[] = lines.map((l) => {
          const id = uid('tk');
          return {
            id,
            orderId,
            eventId,
            ticketTypeId: l.ticketTypeId,
            ticketTypeName: l.ticketTypeName,
            holderName,
            holderAvatar,
            qty: l.qty,
            cost: +(l.qty * l.price).toFixed(2),
            qrValue: `NEST|${id}|${eventId}|${l.ticketTypeId}|me`,
            scanned: false,
            purchasedAt: now,
          };
        });
        const order: Order = {
          id: orderId,
          eventId,
          buyerId: 'me',
          buyerName: holderName,
          buyerAvatar: holderAvatar ?? '',
          lines,
          subtotal: subtotal ?? +(total - tax - (fees ?? 0)).toFixed(2),
          tax,
          total,
          fees,
          answers,
          termsAccepted,
          createdAt: now,
          status: 'paid',
          ticketIds: tickets.map((t) => t.id),
        };
        set((s) => ({ myTickets: [...tickets, ...s.myTickets], orders: [order, ...s.orders], soldTickets: [...tickets, ...s.soldTickets] }));
        useEventsStore.getState().recordSales(eventId, lines);
        return order;
      },

      scanTicket: (qrValue) => {
        const all = [...get().soldTickets, ...get().myTickets];
        const ticket = all.find((t) => t.qrValue === qrValue || t.id === qrValue.split('|')[1]);
        if (!ticket) return { ok: false, reason: 'Ticket not found' };
        if (ticket.scanned) return { ok: false, ticket, reason: 'Already scanned' };
        const event = useEventsStore.getState().events.find((e) => e.id === ticket.eventId);
        if (event?.validityEnabled) {
          const tt = event.ticketTypes.find((t) => t.id === ticket.ticketTypeId);
          const state = validityState(validityWindow(ticketValidity(tt), ticket.purchasedAt));
          if (state === 'expired') return { ok: false, ticket, reason: 'Ticket expired' };
          if (state === 'upcoming') return { ok: false, ticket, reason: 'Ticket not valid yet' };
        }
        get().markScanned(ticket.id);
        return { ok: true, ticket: { ...ticket, scanned: true } };
      },

      markScanned: (ticketId) => {
        const at = new Date().toISOString();
        set((s) => ({
          soldTickets: s.soldTickets.map((t) => (t.id === ticketId ? { ...t, scanned: true, scannedAt: at } : t)),
          myTickets: s.myTickets.map((t) => (t.id === ticketId ? { ...t, scanned: true, scannedAt: at } : t)),
        }));
      },

      sendComplimentary: ({ eventId, ticketTypeId, ticketTypeName, qty, recipientName, recipientAvatar }) => {
        const id = uid('tk');
        const ticket: Ticket = {
          id,
          orderId: uid('o'),
          eventId,
          ticketTypeId,
          ticketTypeName,
          holderName: recipientName,
          holderAvatar: recipientAvatar,
          qty,
          cost: 0,
          qrValue: `NEST|${id}|${eventId}|${ticketTypeId}|comp`,
          scanned: false,
          purchasedAt: new Date().toISOString(),
          complimentary: true,
        };
        set((s) => ({ soldTickets: [ticket, ...s.soldTickets] }));
      },

      sellAtDoor: ({ eventId, lines, payment }) => {
        const orderId = uid('o');
        const now = new Date().toISOString();
        const tickets: Ticket[] = lines.map((l) => {
          const id = uid('tk');
          return {
            id,
            orderId,
            eventId,
            ticketTypeId: l.ticketTypeId,
            ticketTypeName: l.ticketTypeName,
            holderName: 'Door sale',
            qty: l.qty,
            cost: +(l.qty * l.price).toFixed(2),
            qrValue: `NEST|${id}|${eventId}|${l.ticketTypeId}|door`,
            scanned: false,
            purchasedAt: now,
            doorSale: { payment },
          };
        });
        const subtotal = +tickets.reduce((n, t) => n + t.cost, 0).toFixed(2);
        const order: Order = {
          id: orderId,
          eventId,
          buyerId: 'door',
          buyerName: 'Door sale',
          buyerAvatar: '',
          lines,
          subtotal,
          tax: 0,
          total: subtotal,
          createdAt: now,
          status: 'paid',
          ticketIds: tickets.map((t) => t.id),
        };
        set((s) => ({ orders: [order, ...s.orders], soldTickets: [...tickets, ...s.soldTickets] }));
        useEventsStore.getState().recordSales(eventId, lines);
        return tickets;
      },

      resolveRefund: (orderId, action) =>
        set((s) => ({
          orders: s.orders.map((o) => (o.id === orderId ? { ...o, status: action === 'approve' ? 'refunded' : 'declined' } : o)),
        })),
      requestRefund: (orderId, reason, details) => {
        const s = get();
        const at = new Date().toISOString();
        let order = s.orders.find((o) => o.id === orderId);
        if (!order) {
          const tickets = s.myTickets.filter((t) => t.orderId === orderId);
          if (!tickets.length) return undefined;
          const total = +tickets.reduce((n, t) => n + t.cost, 0).toFixed(2);
          order = {
            id: orderId,
            eventId: tickets[0]!.eventId,
            buyerId: 'me',
            buyerName: tickets[0]!.holderName,
            buyerAvatar: tickets[0]!.holderAvatar ?? '',
            lines: tickets.map((t) => ({ ticketTypeId: t.ticketTypeId, ticketTypeName: t.ticketTypeName, qty: t.qty, price: t.qty ? +(t.cost / t.qty).toFixed(2) : 0 })),
            subtotal: total,
            tax: 0,
            total,
            createdAt: tickets[0]!.purchasedAt,
            status: 'paid',
            ticketIds: tickets.map((t) => t.id),
          };
        }
        const updated: Order = { ...order, status: 'refund_requested', refundReason: reason, refundDetails: details || undefined, refundRequestedAt: at };
        set((st) => ({ orders: st.orders.some((o) => o.id === orderId) ? st.orders.map((o) => (o.id === orderId ? updated : o)) : [updated, ...st.orders] }));
        return updated;
      },

      rsvps: {},
      rsvp: (eventId, entry) => set((s) => ({ rsvps: { ...s.rsvps, [eventId]: { ...entry, at: new Date().toISOString() } } })),
      cancelRsvp: (eventId) =>
        set((s) => {
          const { [eventId]: _removed, ...rest } = s.rsvps;
          return { rsvps: rest };
        }),
      unlockedEvents: [],
      unlockEvent: (eventId) => set((s) => ({ unlockedEvents: s.unlockedEvents.includes(eventId) ? s.unlockedEvents : [...s.unlockedEvents, eventId] })),
    }),
    { name: 'nest.tickets', storage: zustandStorage },
  ),
);

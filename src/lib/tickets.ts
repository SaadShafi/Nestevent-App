import type { TicketType } from '@/data/types';

/** A ticket a guest can see and buy on the event page (drives the "From $X" price). */
export function isPubliclyPurchasable(t: TicketType) {
  return t.enabled && !t.isGuestList && !t.options?.hidden && !t.options?.disabled && t.options?.availableOnline !== false;
}

/** Cheapest publicly purchasable ticket; falls back to all tickets, then `fallback`. */
export function lowestTicketPrice(ticketTypes: TicketType[], fallback = 0) {
  const priced = ticketTypes.filter(isPubliclyPurchasable);
  const pool = priced.length ? priced : ticketTypes;
  return pool.length ? Math.min(...pool.map((t) => t.price)) : fallback;
}

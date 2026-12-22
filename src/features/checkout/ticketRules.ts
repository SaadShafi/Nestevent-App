import { API_ENABLED } from '@/api/config';
import type { TicketTypeDto } from '@/api/types';
import type { TicketType } from '@/data/types';
import { formatShortDate, formatTime } from '@/lib/format';
import { ruleSentence } from '@/lib/ticketing';

/**
 * Guest-side rules for the Posh-style ticket options (TicketType.options). Every option is optional,
 * so mock / older ticket types fall through to "listed and on sale".
 */

export type TicketStatus = 'available' | 'sold_out' | 'not_started' | 'ended' | 'locked';

export type TicketAvailability = {
  /** Listed on the guest cart at all. */
  visible: boolean;
  status: TicketStatus;
  /** Short reason shown instead of the stepper ("Sold out", "Sales start Aug 2, 2026 · 9:00 PM"…). */
  label?: string;
  /** Sold out but the organizer collects a waitlist. */
  waitlist: boolean;
};

/** API mode: what the shared mapper drops from TicketTypeDto (computed `status`, K3 `waitlistEnabled`). */
export type ServerTicketState = Pick<TicketTypeDto, 'status' | 'waitlistEnabled'>;

const ts = (iso?: string) => (iso ? new Date(iso).getTime() : NaN);

/** W3: `markedSoldOut` is only the mapper's copy of the server's computed `sold_out` status (no manual flag). */
export function isSoldOut(tt: TicketType) {
  return !!tt.options?.markedSoldOut || !!tt.options?.disabled || tt.sold >= tt.quantity;
}

export function salesEnded(tt: TicketType, now = Date.now()) {
  const end = ts(tt.options?.salesEnd);
  return !Number.isNaN(end) && now > end;
}

export function salesNotStarted(tt: TicketType, now = Date.now()) {
  const start = ts(tt.options?.salesStart);
  return !Number.isNaN(start) && now < start;
}

/** Whether the ticket this one is linked to has met its condition (sold out / sales ended). Missing target → met. */
function linkMet(tt: TicketType, all: TicketType[], now: number) {
  const link = tt.options?.link;
  if (!link || link.active === false) return true;
  const target = all.find((t) => t.id === link.ticketTypeId);
  if (!target) return true;
  return link.condition === 'sells_out' ? isSoldOut(target) : salesEnded(target, now) || isSoldOut(target);
}

function linkLabel(tt: TicketType, all: TicketType[]) {
  const link = tt.options?.link;
  const target = all.find((t) => t.id === link?.ticketTypeId);
  if (!link || !target) return 'Not available yet';
  return ruleSentence(link, target);
}

const when = (iso: string) => `${formatShortDate(iso)} · ${formatTime(iso)}`;

/**
 * `server` / `eventWaitlist` (API mode): K3 — a sold-out type offers the waitlist unless the host turned it off on
 * the event or the type (both default on).
 */
export function ticketAvailability(tt: TicketType, all: TicketType[], now = Date.now(), server?: ServerTicketState, eventWaitlist?: boolean): TicketAvailability {
  const o = tt.options ?? {};
  const met = linkMet(tt, all, now);
  const visible = tt.enabled !== false && !o.hidden && !(o.link?.mode === 'hidden_until' && !met);
  const waitlist = API_ENABLED ? eventWaitlist !== false && server?.waitlistEnabled !== false : !!o.waitlist;

  if (o.link?.mode === 'cant_buy_until' && !met) return { visible, status: 'locked', label: linkLabel(tt, all), waitlist: false };
  if (isSoldOut(tt)) return { visible, status: 'sold_out', label: 'Sold out', waitlist };
  if (salesNotStarted(tt, now)) return { visible, status: 'not_started', label: `Sales start ${when(o.salesStart!)}`, waitlist: false };
  if (salesEnded(tt, now)) return { visible, status: 'ended', label: 'Sales ended', waitlist: false };
  return { visible, status: 'available', waitlist: false };
}

/** Largest quantity a guest can put in one order (per-order max, capped by remaining stock). */
export function maxSelectable(tt: TicketType) {
  return Math.max(0, Math.min(tt.maxPerOrder || 1, tt.quantity - tt.sold));
}

export function minSelectable(tt: TicketType) {
  return Math.max(1, tt.minPerOrder || 1);
}

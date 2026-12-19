import type { Order, Ticket } from '@/data/types';
import { colors } from '@/theme';

/** Figma "Request Refund" reasons. The last one needs details. */
export const REFUND_REASONS = [
  "I can't attend the event anymore",
  'Event date or time changed',
  'Event was cancelled',
  'Purchased by mistake',
  'Other (please specify)',
] as const;

export const OTHER_REASON = REFUND_REASONS[REFUND_REASONS.length - 1];

/** Stable "EVT-10428"-style order code derived from the order id. */
export function refundOrderCode(orderId: string) {
  let h = 0;
  for (let i = 0; i < orderId.length; i++) h = (h * 31 + orderId.charCodeAt(i)) >>> 0;
  return `EVT-${10000 + (h % 90000)}`;
}

export type RefundState = 'under_review' | 'approved' | 'declined';

export function refundState(order: Order | undefined): RefundState | null {
  if (!order) return null;
  if (order.status === 'refund_requested') return 'under_review';
  if (order.status === 'refunded') return 'approved';
  if (order.status === 'declined') return 'declined';
  return null;
}

/**
 * Status pill + note. "Under Review" is the Figma design; Approved / Declined are not designed in Figma and
 * follow the same pill style in success / danger tones.
 */
export const REFUND_STATUS: Record<RefundState, { label: string; fg: string; bg: string; note: string }> = {
  under_review: {
    label: 'Under Review',
    fg: colors.primary,
    bg: 'rgba(255,107,0,0.16)',
    note: "We'll Notify You Once Your Refund Request Is Approved Or Declined.",
  },
  approved: {
    label: 'Approved',
    fg: colors.success,
    bg: colors.successSoft,
    note: 'Your Refund Was Approved. The Amount Will Be Returned To Your Original Payment Method Within 5–10 Business Days.',
  },
  declined: {
    label: 'Declined',
    fg: colors.danger,
    bg: colors.dangerSoft,
    note: 'The Organizer Declined This Refund Request. Your Tickets Remain Valid For The Event.',
  },
};

/** The current user's order for an event (orders may be missing for older mock tickets). */
export function myOrderIdForEvent(myTickets: Ticket[], eventId: string) {
  return myTickets.find((t) => t.eventId === eventId && !t.complimentary)?.orderId;
}

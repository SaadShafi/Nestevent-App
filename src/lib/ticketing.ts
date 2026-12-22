import type { CustomFee, TicketGroup, TicketLink, TicketType, TicketValidity } from '@/data/types';

import { formatCurrency } from './format';

/* ─── Ticket groups ────────────────────────────────────────────────────────── */

/** One collapsible card in the Ticket Types hub / Cart / Sell Ticket: a real group, or a lone ticket type. */
export type TicketSection = {
  key: string;
  group?: TicketGroup;
  title: string;
  tickets: TicketType[];
};

/**
 * Groups first (in event order), then every ticket type that isn't in a group as its own section.
 * `guestView` drops hidden groups (and their tickets) — "Visible groups will be shown on the event page and checkout".
 */
export function ticketSections(ticketTypes: TicketType[], groups: TicketGroup[] = [], opts: { guestView?: boolean } = {}): TicketSection[] {
  const byId = new Map(ticketTypes.map((t) => [t.id, t]));
  const grouped = new Set<string>();
  const sections: TicketSection[] = [];
  groups.forEach((g) => {
    const tickets = g.ticketTypeIds.map((id) => byId.get(id)).filter((t): t is TicketType => !!t);
    tickets.forEach((t) => grouped.add(t.id));
    if (opts.guestView && !g.visible) return;
    sections.push({ key: g.id, group: g, title: g.name, tickets });
  });
  ticketTypes.forEach((t) => {
    if (!grouped.has(t.id)) sections.push({ key: t.id, title: t.name, tickets: [t] });
  });
  return sections;
}

/** Ticket types hidden from guests because their group is hidden. */
export function hiddenByGroup(groups: TicketGroup[] = []) {
  return new Set(groups.filter((g) => !g.visible).flatMap((g) => g.ticketTypeIds));
}

/** "$149 · 3 Tickets" — cheapest ticket in the section and how many ticket types it holds. */
export function sectionMeta(tickets: TicketType[]) {
  const price = tickets.length ? Math.min(...tickets.map((t) => t.price)) : 0;
  return `${price > 0 ? formatCurrency(price) : 'Free'} · ${tickets.length} Ticket${tickets.length === 1 ? '' : 's'}`;
}

/** Drop ticket ids that no longer exist and remove a deleted ticket from every group. */
export function pruneGroups(groups: TicketGroup[] = [], ticketTypes: TicketType[]) {
  const ids = new Set(ticketTypes.map((t) => t.id));
  return groups.map((g) => ({ ...g, ticketTypeIds: g.ticketTypeIds.filter((id) => ids.has(id)) }));
}

/* ─── Conditional ticket rules ─────────────────────────────────────────────── */

export const isRuleActive = (link?: TicketLink) => !!link && link.active !== false;

/** "Available after Door Price sells out" */
export function ruleSentence(link: TicketLink, target?: TicketType) {
  const name = target?.name ?? 'the linked ticket';
  return link.condition === 'sells_out' ? `Available after ${name} sells out` : `Available after ${name} sales end`;
}

/** "Tier 3 tickets will be unlocked once Door Price tickets are sold out." */
export function ruleSummary(controlled: TicketType, link: TicketLink, target?: TicketType, opts: { automatically?: boolean } = {}) {
  const auto = opts.automatically ? ' automatically' : '';
  const t = target?.name ?? 'the linked ticket';
  const verb = link.mode === 'hidden_until' ? 'shown' : 'unlocked';
  return link.condition === 'sells_out'
    ? `${controlled.name} will be ${verb}${auto} once ${t} tickets are sold out.`
    : `${controlled.name} will be ${verb}${auto} once ${t} sales end.`;
}

/* ─── Ticket validity ──────────────────────────────────────────────────────── */

/** Validity rule for a ticket type, reading the legacy `validUntil` field too. */
export function ticketValidity(tt: TicketType | undefined): TicketValidity | undefined {
  const o = tt?.options;
  if (!o) return undefined;
  if (o.validity) return o.validity;
  if (o.validUntil) return { mode: 'datetime', until: o.validUntil };
  return undefined;
}

/** Concrete window for one purchased ticket. Date-only rules cover whole days. */
export function validityWindow(v: TicketValidity | undefined, purchasedAt?: string): { from?: Date; until?: Date } {
  if (!v) return {};
  if (v.mode === 'duration') {
    const start = purchasedAt ? new Date(purchasedAt) : new Date();
    return { from: start, until: new Date(start.getTime() + (v.durationHours ?? 0) * 3600_000) };
  }
  const from = v.from ? new Date(v.from) : undefined;
  const until = v.until ? new Date(v.until) : undefined;
  if (v.mode === 'date') {
    from?.setHours(0, 0, 0, 0);
    until?.setHours(23, 59, 59, 999);
  }
  return { from, until };
}

export type ValidityState = 'valid' | 'expired' | 'upcoming';

export function validityState(win: { from?: Date; until?: Date }, now = Date.now()): ValidityState {
  if (win.until && now > win.until.getTime()) return 'expired';
  if (win.from && now < win.from.getTime()) return 'upcoming';
  return 'valid';
}

/** "Aug 21, 2026, 6:00 PM" (Figma validity format). */
export function formatValidity(d: Date, dateOnly = false) {
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  if (dateOnly) return date;
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${date}, ${time}`;
}

/** "Valid: Aug 21, 2026, 6:00 PM - Aug 23, 2026, 11:59 PM" / "Valid: 24 hours after purchase" */
export function validityLabel(v: TicketValidity) {
  if (v.mode === 'duration') {
    const h = v.durationHours ?? 0;
    return `Valid: ${h % 24 === 0 && h >= 24 ? `${h / 24} day${h === 24 ? '' : 's'}` : `${h} hour${h === 1 ? '' : 's'}`} after purchase`;
  }
  const only = v.mode === 'date';
  const from = v.from ? formatValidity(new Date(v.from), only) : 'Any time';
  const until = v.until ? formatValidity(new Date(v.until), only) : 'No expiry';
  return `Valid: ${from} - ${until}`;
}

/* ─── Custom fees ──────────────────────────────────────────────────────────── */

export const isFeeEnabled = (f: CustomFee) => f.enabled !== false;

/** "$5.00 (Fixed)" / "3% (Percentage)" — Custom Checkout Fees list. */
export function feeSummary(f: CustomFee) {
  return f.type === 'percentage' ? `${f.amount}% (Percentage)` : `${formatCurrency(f.amount, { decimals: 2 })} per ticket (Fixed)`;
}

/** "Facility Fee (Fixed)" / "Event Service Fee (3%)" — checkout fee breakdown. */
export function feeLineLabel(f: CustomFee) {
  return f.type === 'percentage' ? `${f.name} (${f.amount}%)` : `${f.name} (Fixed)`;
}

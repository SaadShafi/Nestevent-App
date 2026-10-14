import { IMG, avatar } from '@/data/images';
import type { EventItem, EventStatus, Organization, TicketType } from '@/data/types';
import { uid } from '@/lib/format';
import { DEFAULT_COORDS } from '@/lib/location';
import type { EventDraft } from '@/store';

export const toDate = (iso: string | null | undefined): Date | null => (iso ? new Date(iso) : null);

/** Merge the calendar day of `dateIso` with the clock time of `timeIso` into one ISO string. */
export function combineDateTime(dateIso: string | null, timeIso: string | null): string {
  const d = dateIso ? new Date(dateIso) : new Date();
  if (timeIso) {
    const t = new Date(timeIso);
    d.setHours(t.getHours(), t.getMinutes(), 0, 0);
  }
  return d.toISOString();
}

/** "10:00 PM" → Date (today). Ticket types keep times as display labels. */
export function timeLabelToDate(label?: string | null): Date | null {
  if (!label) return null;
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i.exec(label.trim());
  if (!m) return null;
  let h = parseInt(m[1] ?? '0', 10);
  const min = parseInt(m[2] ?? '0', 10);
  const ampm = (m[3] ?? '').toUpperCase();
  if (ampm === 'PM' && h < 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  const d = new Date();
  d.setHours(h, min, 0, 0);
  return d;
}

/** Date → "10:00 PM" (matches mock ticket-type time labels). */
export function dateToTimeLabel(d: Date | null): string | undefined {
  if (!d) return undefined;
  let h = d.getHours();
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${String(d.getMinutes()).padStart(2, '0')} ${ampm}`;
}

/** "$35 · Qty 1,000 · Max 4 · 21+" / "$25 · Qty 300 · Sale ends Aug 15" */
export function ticketSummary(tt: TicketType, opts: { qty?: boolean } = {}) {
  const parts = [tt.price > 0 ? `$${tt.price}` : 'Free'];
  if (opts.qty !== false) parts.push(`Qty ${tt.quantity.toLocaleString('en-US')}`);
  if (tt.saleEnds) parts.push(`Sale ends ${tt.saleEnds}`);
  else parts.push(`Max ${tt.maxPerOrder}`);
  if (tt.ageRestriction && tt.ageRestriction !== 'None') parts.push(tt.ageRestriction);
  return parts.join(' · ');
}

/** Stable pseudo order number "#NG2248219" derived from the order id. */
export function orderNumber(id: string, dash = false) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  const digits = String(1000000 + (h % 9000000));
  return dash ? `#NG-${digits.slice(2)}` : `#NG${digits}`;
}

/** Seed ticket types for the wizard hub (matches the Figma "Ticket configuration hub"). */
export function defaultTicketTypes(): TicketType[] {
  return [
    { id: uid('tt'), name: 'General', price: 35, quantity: 300, sold: 0, minPerOrder: 1, maxPerOrder: 4, enabled: true, startTime: '10:00 PM', endTime: '4:00 AM', accessArea: 'General' },
    { id: uid('tt'), name: 'VIP', price: 85, quantity: 300, sold: 0, minPerOrder: 1, maxPerOrder: 2, ageRestriction: '21+', enabled: true, startTime: '10:00 PM', endTime: '4:00 AM', accessArea: 'VIP' },
    { id: uid('tt'), name: 'Guest List', price: 25, quantity: 300, sold: 0, minPerOrder: 1, maxPerOrder: 4, saleEnds: 'Aug 15', isGuestList: true, enabled: false },
  ];
}

export type TicketPresetKey =
  | 'blank'
  | 'general'
  | 'vip'
  | 'early_bird'
  | 'phase2'
  | 'table'
  | 'group'
  | 'guest_list'
  | 'door'
  | 'donation';

export type TicketPreset = {
  key: TicketPresetKey;
  label: string;
  subtitle: string;
  icon: import('@/components/ui').IoniconName;
  /** Prefill for the Add ticket form; everything else falls back to the form defaults. */
  values: Partial<Omit<TicketType, 'id' | 'sold'>>;
};

/** Quick starting points shown when the organizer taps "+ Add ticket type". */
export const TICKET_PRESETS: TicketPreset[] = [
  { key: 'blank', label: 'Blank ticket', subtitle: 'Start from scratch', icon: 'add-circle-outline', values: {} },
  {
    key: 'general',
    label: 'General Admission',
    subtitle: 'Standard entry ticket',
    icon: 'ticket-outline',
    values: { name: 'General Admission', price: 25, quantity: 300, maxPerOrder: 6, accessArea: 'General' },
  },
  {
    key: 'vip',
    label: 'VIP',
    subtitle: 'Premium access, limited quantity',
    icon: 'diamond-outline',
    values: { name: 'VIP', price: 85, quantity: 50, maxPerOrder: 4, accessArea: 'VIP', ageRestriction: '21+', description: 'Priority entry and VIP area access.' },
  },
  {
    key: 'early_bird',
    label: 'Early Bird',
    subtitle: 'Discounted, sales end early',
    icon: 'alarm-outline',
    values: { name: 'Early Bird', price: 15, quantity: 100, maxPerOrder: 4, accessArea: 'General', options: { groups: ['Early Bird'] } },
  },
  {
    key: 'phase2',
    label: 'Tier / Phase 2',
    subtitle: 'Goes on sale when the tier before sells out',
    icon: 'layers-outline',
    values: { name: 'Phase 2', price: 30, quantity: 200, maxPerOrder: 6, accessArea: 'General', options: { groups: ['Tiers'] } },
  },
  {
    key: 'table',
    label: 'Table / Bottle service',
    subtitle: 'One ticket per table, requires approval',
    icon: 'wine-outline',
    values: {
      name: 'Table Service',
      price: 500,
      quantity: 10,
      minPerOrder: 1,
      maxPerOrder: 1,
      accessArea: 'VIP',
      ageRestriction: '21+',
      description: 'Reserved table for up to 6 guests with bottle service.',
      options: { groups: ['Tables'], requireApproval: true, limitQuantity: true },
    },
  },
  {
    key: 'group',
    label: 'Group bundle',
    subtitle: 'Sold in groups of 4+',
    icon: 'people-outline',
    values: { name: 'Group of 4', price: 90, quantity: 50, minPerOrder: 4, maxPerOrder: 8, accessArea: 'General', options: { limitQuantity: true } },
  },
  {
    key: 'guest_list',
    label: 'Guest list / Free RSVP',
    subtitle: 'Free entry, approval optional',
    icon: 'person-add-outline',
    values: { name: 'Guest List', price: 0, quantity: 100, maxPerOrder: 2, accessArea: 'General', options: { allowTransfers: false } },
  },
  {
    key: 'door',
    label: 'Door price',
    subtitle: 'Sold in person at the door',
    icon: 'storefront-outline',
    values: { name: 'Door Price', price: 40, quantity: 100, maxPerOrder: 4, accessArea: 'General', options: { availableOnline: false, availableInPerson: true } },
  },
  {
    key: 'donation',
    label: 'Donation / Supporter',
    subtitle: 'Optional extra to support the event',
    icon: 'heart-outline',
    values: { name: 'Supporter', price: 10, quantity: 1000, maxPerOrder: 10, description: 'Pay a little extra to support the organizers.', options: { absorbFees: true } },
  },
];

/** Status chips for a ticket type (organizer cards). */
export function ticketStatusChips(tt: TicketType): { label: string; tone: 'muted' | 'danger' | 'warning' | 'info' | 'success' }[] {
  const o = tt.options ?? {};
  const chips: { label: string; tone: 'muted' | 'danger' | 'warning' | 'info' | 'success' }[] = [];
  if (o.hidden) chips.push({ label: 'Hidden', tone: 'muted' });
  if (o.disabled) chips.push({ label: 'Disabled', tone: 'danger' });
  if (o.markedSoldOut || tt.sold >= tt.quantity) chips.push({ label: 'Sold out', tone: 'danger' });
  if (o.password) chips.push({ label: 'Password', tone: 'warning' });
  if (o.requireApproval) chips.push({ label: 'Approval', tone: 'info' });
  if (o.link) chips.push({ label: 'Linked', tone: 'info' });
  if (o.waitlist) chips.push({ label: 'Waitlist', tone: 'muted' });
  const online = o.availableOnline !== false;
  const door = !!o.availableInPerson;
  if (online && door) chips.push({ label: 'Online + Door', tone: 'success' });
  else if (door) chips.push({ label: 'Door only', tone: 'success' });
  else if (!online) chips.push({ label: 'Not online', tone: 'muted' });
  return chips;
}

/** Copy of a ticket type with a fresh id, no sales and "(copy)" suffix. */
export function duplicateTicketType(tt: TicketType): TicketType {
  return { ...tt, id: uid('tt'), name: `${tt.name} (copy)`, sold: 0, options: tt.options ? { ...tt.options, link: undefined } : undefined };
}

export function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item as T);
  return next;
}

export const GUEST_AVATARS =[avatar(5), avatar(9), avatar(16), avatar(25)];

/** Build a publishable EventItem out of the wizard draft. */
export function draftToEvent(draft: EventDraft, org: Organization | undefined, status: EventStatus, existing?: EventItem): EventItem {
  const enabled = draft.ticketTypes.filter((t) => t.enabled && !t.isGuestList);
  const priced = enabled.length ? enabled : draft.ticketTypes;
  const priceFrom = priced.length ? Math.min(...priced.map((t) => t.price)) : 0;
  const cover = draft.flyer ?? draft.photos[0] ?? existing?.cover ?? IMG.flyerUrban;
  return {
    id: draft.id,
    title: draft.name.trim() || 'Untitled event',
    subtitle: existing?.subtitle ?? org?.name,
    category: existing?.category ?? org?.category ?? 'Music',
    genre: existing?.genre ?? org?.category,
    cover,
    gallery: draft.photos.length ? draft.photos : [cover],
    organizationId: draft.organizationId ?? org?.id ?? '',
    description: draft.description,
    startDate: combineDateTime(draft.startDate, draft.startTime),
    endDate: combineDateTime(draft.endDate ?? draft.startDate, draft.endTime ?? draft.startTime),
    venueName: draft.venueName,
    address: draft.location,
    city: draft.city,
    country: draft.country,
    zipcode: draft.zipcode || undefined,
    coords: draft.coords ?? existing?.coords ?? DEFAULT_COORDS,
    priceFrom,
    attendees: existing?.attendees ?? 0,
    attendeeAvatars: existing?.attendeeAvatars ?? [],
    ticketTypes: draft.ticketTypes,
    visibility: draft.visibility,
    password: draft.visibility === 'password' ? draft.password : undefined,
    attendance: draft.attendance,
    showAttendeesPublic: draft.showAttendeesPublic,
    guestList: { ...draft.guestList, capacity: parseInt(draft.guestList.capacity, 10) || 0 },
    status,
    checkout: draft.checkout ?? existing?.checkout,
    boosted: existing?.boosted || !!draft.boost,
    stats: existing?.stats,
  };
}

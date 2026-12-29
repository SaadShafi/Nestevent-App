/**
 * DTO → app-model mappers. The API speaks integer cents; every screen in the app speaks dollars, so the
 * conversion happens here and nowhere else.
 */
import type { EventItem, EventStatus, EventVisibility, Order, Organization, Ticket, TicketType, User } from '@/data/types';
import type { EventDto, MeDto, OrderDto, OrganizationDto, PublicUserDto, TicketDto, TicketTypeDto } from './types';

export const toDollars = (cents: number | null | undefined) => Math.round(cents ?? 0) / 100;
export const toCents = (dollars: number | null | undefined) => Math.round((dollars ?? 0) * 100);

const FALLBACK_AVATAR = '';

/**
 * The app refers to the signed-in user as `'me'` everywhere (ownerId, authorId, senderId…). Server ids for
 * the current account are aliased to `'me'` here so none of those checks need to change.
 */
let selfId: string | null = null;
export const setSelfId = (id: string | null) => {
  selfId = id;
};
export const getSelfId = () => selfId;
export const ownId = (id: string) => (selfId && id === selfId ? 'me' : id);

export function mapUser(u: PublicUserDto | MeDto): User {
  const me = u as Partial<MeDto>;
  return {
    id: ownId(u.id),
    firstName: u.firstName,
    lastName: u.lastName,
    displayName: u.displayName,
    email: me.email ?? '',
    phone: me.phone ?? '',
    avatar: u.avatar ?? FALLBACK_AVATAR,
    cover: u.cover ?? undefined,
    bio: u.bio ?? '',
    location: u.location?.label ?? [u.location?.city, u.location?.country].filter(Boolean).join(', '),
    city: u.location?.city,
    country: u.location?.country,
    state: u.location?.state,
    zipcode: u.location?.zipcode,
    role: me.preferredMode === 'host' ? 'organizer' : 'guest',
    verified: u.verified,
    title: u.title,
    posts: u.stats?.posts ?? 0,
    followers: u.stats?.followers ?? 0,
    following: u.stats?.following ?? 0,
    socials: { instagram: u.socials?.instagram, x: u.socials?.x, youtube: u.socials?.youtube, snapchat: u.socials?.snapchat },
    interests: u.interests ?? [],
    mutualFriends: (u as PublicUserDto).mutualFollowers,
    shareUrl: (u as PublicUserDto).shareUrl ?? undefined,
  };
}

export function mapOrganization(o: OrganizationDto): Organization {
  return {
    id: o.id,
    name: o.name,
    logo: o.logo ?? '',
    cover: o.cover ?? '',
    type: o.type,
    category: o.categories?.[0] ?? '',
    description: o.description ?? '',
    followers: o.stats?.followers ?? 0,
    rating: o.rating?.avg ?? 0,
    ratingCount: o.rating?.count ?? 0,
    verified: o.verified,
    categories: o.categories ?? [],
    email: o.email ?? '',
    phone: o.phone ?? '',
    socials: { instagram: o.socials?.instagram, x: o.socials?.x, youtube: o.socials?.youtube, snapchat: o.socials?.snapchat },
    country: o.location?.country,
    state: o.location?.state,
    city: o.location?.city,
    location: o.location?.address,
    zipcode: o.location?.zipcode,
    ownerId: o.myRole === 'owner' || o.myMembership?.role === 'owner' ? 'me' : ownId(o.ownerId),
    shareUrl: o.shareUrl ?? undefined,
    myMembership: o.myMembership ?? undefined,
  };
}

export function mapTicketType(t: TicketTypeDto): TicketType {
  return {
    id: t.id,
    name: t.name,
    // Show the buyer's all-in price (fee-inclusive) as the API guide requires.
    price: toDollars(t.allInPrice ?? t.price),
    quantity: t.quantity,
    sold: t.sold,
    minPerOrder: t.minPerOrder,
    maxPerOrder: t.maxPerOrder,
    ageRestriction: t.ageRestriction && t.ageRestriction !== 'none' ? t.ageRestriction : undefined,
    description: t.description,
    accessArea: t.accessArea,
    checkoutNote: t.checkoutNote,
    saleEnds: t.salesEndAt ?? undefined,
    isGuestList: t.isGuestList,
    enabled: t.enabled && t.onSale !== false,
    options: {
      hidden: t.hidden,
      disabled: !t.enabled,
      salesStart: t.salesStartAt ?? undefined,
      salesEnd: t.salesEndAt ?? undefined,
      allowTransfers: t.transferable,
      markedSoldOut: t.status === 'sold_out',
    },
  };
}

const QUESTION_KIND = { text: 'text', single_select: 'single', multi_select: 'multi', file_upload: 'file' } as const;

const VISIBILITY: Record<string, EventVisibility> = { public: 'public', private: 'private', invite_only: 'invite', invite: 'invite', password: 'password' };

function mapStatus(s: EventDto['status'], endAt: string): EventStatus {
  if (s === 'draft' || s === 'pending_review') return 'draft';
  // Cancelled / suspended events are no longer on sale; list them with past events (see `EventItem.serverStatus`).
  if (s === 'completed' || s === 'cancelled' || s === 'suspended' || new Date(endAt).getTime() < Date.now()) return 'past';
  return 'live';
}

// ---------- Taxonomy labels (keys from the API, labels for display) ----------
const taxonomyLabels = new Map<string, Map<string, string>>();
export function setTaxonomyLabels(kind: string, entries: { key: string; label: string }[]) {
  taxonomyLabels.set(kind, new Map(entries.map((e) => [e.key, e.label])));
}
/** Label for a taxonomy key; an unknown key is shown humanised (`food_and_drink` → "Food and drink"). */
export function taxonomyLabel(kind: string, key: string | undefined) {
  if (!key) return '';
  const hit = taxonomyLabels.get(kind)?.get(key);
  if (hit) return hit;
  return /^[a-z0-9_]+$/.test(key) ? key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : key;
}

export function mapEvent(e: EventDto): EventItem {
  const types = e.ticketTypes ?? [];
  const priced = types.filter((t) => !t.isGuestList && t.enabled).map((t) => t.allInPrice ?? t.price);
  return {
    id: e.id,
    title: e.title,
    subtitle: e.lineup ?? e.tagline,
    category: taxonomyLabel('event_category', e.category),
    categoryKey: e.category,
    genre: e.genre,
    // Same fallback as the web app: events saved with photos but no cover still show their first photo.
    cover: e.cover || e.flyer || e.gallery?.[0] || '',
    flyer: e.flyer ?? '',
    gallery: e.gallery ?? [],
    organizationId: e.organizationId,
    description: e.description ?? '',
    startDate: e.startAt,
    endDate: e.endAt,
    venueName: e.venueName ?? '',
    address: e.location?.address ?? '',
    city: e.location?.city ?? '',
    country: e.location?.country ?? '',
    state: e.location?.state,
    zipcode: e.location?.zipcode,
    coords: { latitude: e.location?.lat ?? 0, longitude: e.location?.lng ?? 0 },
    priceFrom: toDollars(e.priceFrom ?? (priced.length ? Math.min(...priced) : 0)),
    attendees: e.stats?.attendees ?? e.stats?.ticketsSold ?? 0,
    // C2: up to 3 `{id, name, avatar}` objects — the cards render the avatar URIs.
    attendeeAvatars: (e.stats?.attendeeAvatars ?? []).map((a) => (typeof a === 'string' ? a : a.avatar ?? '')).filter(Boolean),
    ticketTypes: types.map(mapTicketType),
    ticketGroups: e.ticketGroups?.map((g) => ({ id: g.id, name: g.name, description: g.description, visible: g.visibility !== 'hidden', ticketTypeIds: g.ticketTypeIds })),
    doorSales: e.doorSales ? { enabled: e.doorSales.enabled, ticketTypeIds: e.doorSales.ticketTypeIds, payment: e.doorSales.tender, issuance: 'qr' } : undefined,
    validityEnabled: e.ticketValidity?.enabled,
    visibility: VISIBILITY[e.visibility] ?? 'public',
    attendance: e.attendance,
    showAttendeesPublic: e.showAttendeesPublic ?? true,
    guestList: {
      enabled: !!e.guestList?.enabled,
      capacity: e.guestList?.capacity ?? 0,
      eligibility: e.guestList?.eligibility ?? '',
      contactCapture: e.guestList?.contactCapture ?? '',
      marketingConsent: e.guestList?.marketingConsent ?? '',
    },
    status: mapStatus(e.status, e.endAt),
    inReview: e.status === 'pending_review',
    serverStatus: e.status,
    checkout: {
      customFees: (e.customFees ?? []).map((f) => ({
        id: f.id,
        name: f.name,
        type: f.type,
        amount: f.type === 'fixed' ? toDollars(f.amount) : f.amount,
        perTicket: false,
        enabled: f.active,
        appliesTo: f.ticketTypeIds,
      })),
      questions: (e.checkoutQuestions ?? []).map((q) => ({ id: q.id, kind: QUESTION_KIND[q.type], question: q.question, options: q.options ?? [], required: q.required })),
      confirmationMessage: e.confirmationMessage ?? '',
      termsOfService: e.terms?.body ?? '',
    },
    boosted: e.boosted,
    stats: e.stats ? { revenue: toDollars(e.stats.revenue), ticketsSold: e.stats.ticketsSold ?? 0, pageVisits: e.stats.views ?? 0 } : undefined,
    shareUrl: e.shareUrl ?? undefined,
    guestListRemaining: e.guestList?.remaining,
    waitlistEnabled: e.waitlistEnabled,
    viewer: e.viewer
      ? {
          favorited: !!e.viewer.favorited,
          hasTicket: !!e.viewer.hasTicket,
          invited: !!e.viewer.invited,
          rsvpOrderId: e.viewer.rsvpOrderId,
          orderIds: e.viewer.orderIds ?? [],
          waitlist: e.viewer.waitlist ?? undefined,
        }
      : undefined,
  };
}

/** E12: all 8 server statuses. `pending` is "Awaiting payment", never Paid. */
const ORDER_STATUS: Record<OrderDto['status'], { status: Order['status']; label: string }> = {
  pending: { status: 'pending', label: 'Awaiting payment' },
  paid: { status: 'paid', label: 'Paid' },
  expired: { status: 'cancelled', label: 'Expired' },
  cancelled: { status: 'cancelled', label: 'Cancelled' },
  refund_requested: { status: 'refund_requested', label: 'Refund requested' },
  refunded: { status: 'refunded', label: 'Refunded' },
  partially_refunded: { status: 'refunded', label: 'Partially refunded' },
  refund_declined: { status: 'declined', label: 'Refund declined' },
};

export function mapOrder(o: OrderDto, ticketIds: string[] = []): Order {
  return {
    id: o.id,
    eventId: o.eventId,
    buyerId: ownId(o.userId),
    buyerName: o.buyer?.name ?? '',
    buyerAvatar: o.buyer?.avatar ?? '',
    lines: o.lines.map((l) => ({ ticketTypeId: l.ticketTypeId, ticketTypeName: l.name, qty: l.qty, price: toDollars(l.unitPrice) })),
    subtotal: toDollars(o.subtotal - (o.discount ?? 0)),
    tax: toDollars(o.tax),
    total: toDollars(o.total),
    fees: toDollars(o.serviceFee + o.customFeesTotal),
    createdAt: o.createdAt,
    status: ORDER_STATUS[o.status]?.status ?? 'paid',
    statusLabel: ORDER_STATUS[o.status]?.label,
    source: o.source,
    refundReason: o.refund?.reason,
    refundDetails: o.refund?.note,
    refundRequestedAt: o.refund?.requestedAt,
    termsAccepted: !!o.terms?.acceptedAt,
    ticketIds,
  };
}

export function mapTicket(t: TicketDto): Ticket {
  return {
    id: t.id,
    orderId: t.orderId,
    eventId: t.eventId,
    ticketTypeId: t.ticketTypeId,
    ticketTypeName: t.ticketTypeName,
    holderName: t.holderName,
    qty: 1,
    cost: toDollars(t.price),
    qrValue: t.qrPayload,
    scanned: t.status === 'used',
    scannedAt: t.scannedAt ?? undefined,
    purchasedAt: t.createdAt,
    complimentary: t.complimentary,
  };
}

/**
 * Host / door ticket lists (GET /events/:id/tickets, scan results). `holderName` is the name printed on the ticket
 * (door / transferred tickets); `holder` is the owning account (name fallback + avatar).
 */
export function mapHostTicket(t: TicketDto): Ticket {
  return { ...mapTicket(t), holderName: t.holderName || t.holder?.name || 'Guest', holderAvatar: t.holder?.avatar };
}

/**
 * Guest-side API extras (chat, notifications, tickets, waitlist, discovery, settings) that the shared
 * `src/api` layer doesn't cover yet, plus their DTO → app-model mappers. Screens call these only in API mode.
 *
 * Never import a store that imports this file (chat.store does) — only plain stores are used here.
 */
import { api } from '@/api/client';
import { mapEvent, mapOrganization, ownId } from '@/api/mappers';
import { discoveryApi, mediaApi } from '@/api/services/platform';
import { eventsApi } from '@/api/services/events';
import { ordersApi, ticketsApi } from '@/api/services/orders';
import { hydrateMyTickets } from '@/api/sync';
import type { ConversationDto, EventDto, MessageAttachmentDto, MessageDto, NotificationDto, OrderDto, OrganizationDto, TicketDto, WaitlistEntryDto } from '@/api/types';
import type { Attachment, Conversation, EventItem, Message, Notification, Organization } from '@/data/types';
import { useEventsStore } from '@/store/events.store';
import { useTicketsStore } from '@/store/tickets.store';

// ---------- Chat ----------

/** Conversation + the other person's public profile (the API embeds it; mock mode reads it from `findUser`). */
export type ChatConversation = Conversation & {
  participant?: { name: string; firstName?: string; avatar: string; online?: boolean };
};
/** Message + delivery state of an optimistic send. */
export type ChatMessage = Message & { clientId?: string; status?: 'sending' | 'failed' };

function mapAttachment(a: MessageAttachmentDto): Attachment {
  const kind: Attachment['kind'] = a.kind === 'image' ? 'image' : a.kind === 'video' ? 'video' : 'file';
  return { kind, uri: a.url, name: a.name, size: a.size, mimeType: a.mimeType, width: a.width, height: a.height };
}

export function mapMessage(m: MessageDto): ChatMessage {
  const list = m.attachments?.length ? m.attachments : m.attachment ? [m.attachment] : [];
  return {
    id: m.id,
    conversationId: m.conversationId,
    senderId: ownId(m.senderId),
    text: m.text ?? '',
    at: m.createdAt,
    // For own messages `read` means the other person has read it (read receipt).
    read: !!m.readAt,
    attachments: list.length ? list.map(mapAttachment) : undefined,
    clientId: m.clientId,
  };
}

export function messagePreview(m: Partial<MessageDto> | null | undefined) {
  if (!m) return '';
  if (m.text) return m.text;
  const n = m.attachments?.length ?? (m.attachment ? 1 : 0);
  if (!n) return '';
  const first = m.attachments?.[0] ?? m.attachment;
  if (first?.kind === 'file') return n === 1 ? `📎 ${first.name ?? 'File'}` : `📎 ${n} Files`;
  if (first?.kind === 'video') return n === 1 ? '🎥 Video' : `📷 ${n} Media`;
  return n === 1 ? '📷 Photo' : `📷 ${n} Photos`;
}

export function mapConversation(c: ConversationDto): ChatConversation {
  const p = c.participant ?? {};
  const name = p.displayName || [p.firstName, p.lastName].filter(Boolean).join(' ') || 'Nest user';
  return {
    id: c.id,
    participantId: p.id ? ownId(p.id) : '',
    lastMessage: messagePreview(c.lastMessage),
    lastAt: c.lastMessage?.createdAt ?? c.updatedAt,
    unread: c.unread ?? 0,
    participant: { name, firstName: p.firstName, avatar: p.avatar ?? '', online: p.online },
  };
}

const MIME_BY_KIND = { image: 'image/jpeg', video: 'video/mp4', file: 'application/octet-stream' } as const;

/** Upload one picked file (purpose `chat_attachment`) and return what goes into `attachments[]`. */
export async function uploadChatAttachment(a: Attachment): Promise<MessageAttachmentDto> {
  const mimeType = a.mimeType || MIME_BY_KIND[a.kind];
  let size = a.size ?? 0;
  if (!size) size = (await (await fetch(a.uri)).blob()).size;
  const name = a.name ?? a.uri.split('/').pop();
  const r = await mediaApi.upload({ uri: a.uri, mimeType, size, name }, 'chat_attachment');
  return { kind: a.kind, url: r.publicUrl, name, size, mimeType, width: a.width, height: a.height };
}

// ---------- Notifications ----------

export type AppNotification = Notification & { type?: string; data?: Record<string, string>; imageUrl?: string };

export function mapNotification(n: NotificationDto): AppNotification {
  return { id: n.id, title: n.title, body: n.body, at: n.createdAt, read: n.read, type: n.type, data: n.data ?? {}, imageUrl: n.imageUrl };
}

/** GET/PATCH /notifications/preferences. `types` lists every type that can be muted. */
export type NotificationPrefs = { pushEnabled: boolean; notificationPrefs: Record<string, boolean>; types?: string[] };

export const notificationPrefsApi = {
  get: () => api.get<NotificationPrefs>('/notifications/preferences'),
  update: (body: { pushEnabled?: boolean; notificationPrefs?: Record<string, boolean> }) => api.patch<NotificationPrefs>('/notifications/preferences', body),
};

/** "post_liked" → "Post liked". */
export const humanizeType = (t: string) => t.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/**
 * Where a notification opens (deep-link ids live in `data`). Returns an expo-router href, `{ url }` for an
 * external link, or null when there is nothing to open.
 */
export function notificationTarget(n: AppNotification, role: 'guest' | 'organizer'): { pathname: string; params?: Record<string, string> } | { url: string } | null {
  const d = n.data ?? {};
  const ev = d.eventId;
  switch (n.type) {
    case 'message_received':
      return d.conversationId ? { pathname: '/messages/[id]', params: { id: d.conversationId } } : { pathname: '/messages' };
    case 'ticket_confirmed':
    case 'complimentary_ticket':
    case 'ticket_transferred':
      if (d.ticketId) return { pathname: '/ticket/[id]', params: { id: d.ticketId } };
      return ev ? { pathname: '/event/[id]/ticket-order', params: { id: ev } } : null;
    case 'order_refunded':
    case 'order_expired_refunded':
    case 'refund_declined':
      return ev && d.orderId ? { pathname: '/event/[id]/refund-status', params: { id: ev, order: d.orderId } } : ev ? { pathname: '/event/[id]', params: { id: ev } } : null;
    case 'refund_requested':
      return ev && role === 'organizer' ? { pathname: '/organizer/event/[id]/refunds', params: { id: ev } } : null;
    case 'review_request':
      return ev ? { pathname: '/event/[id]/review', params: { id: ev } } : null;
    case 'new_follower':
    case 'follow_accepted':
      return d.userId ? { pathname: '/user/[id]', params: { id: ownId(d.userId) } } : null;
    case 'follow_request':
      return { pathname: '/profile/friends' };
    case 'post_liked':
    case 'post_commented':
    case 'comment_replied':
      return d.postId ? { pathname: n.type === 'post_liked' ? '/post/[id]' : '/post/[id]/comments', params: { id: d.postId } } : null;
    case 'team_invite':
      return d.inviteId || d.token ? { pathname: '/organizer/team/invitation', params: { id: d.inviteId ?? d.token! } } : null;
    case 'withdrawal_held':
    case 'withdrawal_rejected':
    case 'withdrawal_paid':
    case 'deposit_approved':
    case 'deposit_rejected':
      return { pathname: '/organizer/wallet' };
    case 'boost_started':
    case 'boost_ended':
    case 'boost_approved':
    case 'boost_rejected':
    case 'boost_stopped':
      return { pathname: '/organizer/marketing/boost' };
    case 'organization_approved':
    case 'organization_rejected':
    case 'organization_changes_requested':
    case 'organization_review':
      return d.organizationId ? { pathname: '/organizer/organization/[id]', params: { id: d.organizationId } } : null;
    case 'event_approved':
    case 'event_rejected':
    case 'sms_blast_completed':
    case 'sms_blast_reviewed':
      return ev && role === 'organizer' ? { pathname: '/organizer/event/[id]', params: { id: ev } } : null;
    default:
      if (ev) return { pathname: '/event/[id]', params: { id: ev } };
      if (d.url) return { url: d.url };
      return null;
  }
}

// ---------- Tickets / orders ----------

/** Server reasons for POST /orders/:id/refund-request (RefundRequestDto). `other` needs a note. */
export const REFUND_REASON_CODES = [
  { code: 'cannot_attend', label: "I can't attend the event anymore" },
  { code: 'scheduling_conflict', label: 'Scheduling conflict' },
  { code: 'found_better_option', label: 'Found a better option' },
  { code: 'personal_emergency', label: 'Personal emergency' },
  { code: 'other', label: 'Other (please specify)' },
] as const;
export type RefundReasonCode = (typeof REFUND_REASON_CODES)[number]['code'];

export const refundReasonLabel = (code: string | undefined) => REFUND_REASON_CODES.find((r) => r.code === code)?.label ?? code;

/** POST /orders/:id/refund-request — body is `{ reason: <code>, note? }` (≤500 chars). */
export const requestRefundRemote = (orderId: string, reason: RefundReasonCode, note?: string) =>
  api.post<OrderDto>(`/orders/${orderId}/refund-request`, { reason, note: note || undefined });

/** POST /tickets/:id/transfer — to an app user by id, email or phone. The QR is re-issued for the new owner. */
export const transferTicketRemote = (ticketId: string, to: { userId?: string; email?: string; phone?: string }) => api.post<TicketDto>(`/tickets/${ticketId}/transfer`, to);

export const getTicketRemote = (id: string) => ticketsApi.get(id);
export const getOrderRemote = (id: string) => ordersApi.get(id);

/** Upsert events into the catalog, keeping everything else. */
function upsertEvents(list: EventItem[]) {
  if (!list.length) return;
  useEventsStore.setState((s) => {
    const map = new Map(s.events.map((e) => [e.id, e]));
    for (const e of list) map.set(e.id, { ...map.get(e.id), ...e });
    return { events: [...map.values()] };
  });
}

function upsertOrganizations(list: Organization[]) {
  if (!list.length) return;
  useEventsStore.setState((s) => {
    const map = new Map(s.organizations.map((o) => [o.id, o]));
    for (const o of list) map.set(o.id, { ...map.get(o.id), ...o });
    return { organizations: [...map.values()] };
  });
}

/**
 * My tickets + orders, then make sure every ticket's event is in the catalog (past events and events from
 * other cities aren't in the default list, so My Tickets would drop them).
 */
export async function refreshMyTicketsRemote() {
  await hydrateMyTickets();
  const known = new Set(useEventsStore.getState().events.map((e) => e.id));
  const missing = [...new Set(useTicketsStore.getState().myTickets.map((t) => t.eventId))].filter((id) => !known.has(id));
  const fetched = await Promise.all(missing.map((id) => eventsApi.get(id).catch(() => null)));
  upsertEvents(fetched.filter((e): e is EventDto => !!e).map(mapEvent));
}

// ---------- Waitlist ----------
export type WaitlistEntry = WaitlistEntryDto;
export const waitlistRemote = {
  /** null when not on the list (404 is treated as "not joined"). */
  mine: async (eventId: string): Promise<WaitlistEntryDto | null> => {
    try {
      const e = await api.get<WaitlistEntryDto | null>(`/events/${eventId}/waitlist/me`);
      return e && e.status !== 'left' && e.status !== 'expired' && e.status !== 'converted' ? e : null;
    } catch (err) {
      if ((err as { status?: number }).status === 404) return null;
      throw err;
    }
  },
  join: (eventId: string, ticketTypeId?: string, qty = 1) => api.post<WaitlistEntryDto>(`/events/${eventId}/waitlist`, { ticketTypeId, qty }),
  leave: (eventId: string) => api.delete(`/events/${eventId}/waitlist`),
  decline: (eventId: string) => api.post(`/events/${eventId}/waitlist/decline`),
};

// ---------- Discovery ----------
/** `category` = public GET /events?category= (the feed needs a session; categories work in browse mode too). */
export type DiscoveryTab = 'foryou' | 'featured' | 'following' | 'tonight' | 'category';
export type DiscoveryPage = { ids: string[]; next: string | number | null };

/**
 * One page of a Home discovery list. Events are merged into the catalog; ids come back in server order.
 * `cursor` is the cursor (feed / following) or the page number (featured / tonight).
 */
export async function discoveryPage(
  tab: DiscoveryTab,
  opts: { cursor?: string | number | null; category?: string; coords?: { lat: number; lng: number } | null } = {},
): Promise<DiscoveryPage> {
  const loc = opts.coords ? { lat: opts.coords.lat, lng: opts.coords.lng } : {};
  let data: EventDto[];
  let next: string | number | null = null;
  if (tab === 'foryou') {
    const r = await discoveryApi.feed({ cursor: (opts.cursor as string) ?? undefined, limit: 20, category: opts.category, ...loc });
    data = r.data;
    next = r.pagination.nextCursor ? String(r.pagination.nextCursor) : null;
  } else if (tab === 'following') {
    const r = await discoveryApi.following({ cursor: (opts.cursor as string) ?? undefined, limit: 20 });
    data = r.data;
    next = r.pagination.nextCursor ? String(r.pagination.nextCursor) : null;
  } else {
    const page = typeof opts.cursor === 'number' ? opts.cursor : 1;
    const r =
      tab === 'featured'
        ? await api.page<EventDto>('/discovery/featured', { page, limit: 20 }, { auth: 'none' })
        : tab === 'category'
          ? await eventsApi.list({ category: opts.category, page, limit: 20, sort: 'soon' })
          : await discoveryApi.tonight({ ...loc, page, limit: 20 });
    data = r.data;
    next = r.pagination.page < r.pagination.totalPages ? page + 1 : null;
  }
  const mapped = data.map(mapEvent);
  upsertEvents(mapped);
  // Events embed a partial organization; add only ones the catalog doesn't have yet.
  const known = new Set(useEventsStore.getState().organizations.map((o) => o.id));
  const defaults: OrganizationDto = { id: '', name: '', categories: [], verified: false, verificationStatus: 'unverified', createdAt: '', ownerId: '', status: 'active', type: '', slug: '' };
  const orgs = data
    .map((e) => e.organization)
    .filter((o): o is Partial<OrganizationDto> => !!o?.id && !!o.name && !known.has(o.id))
    .map((o) => mapOrganization({ ...defaults, ...o } as OrganizationDto));
  upsertOrganizations(orgs);
  return { ids: mapped.map((e) => e.id), next };
}

/** GET /discovery/top-organizers → merged into the catalog, ids in server order. */
export async function topOrganizersRemote() {
  const r = await discoveryApi.topOrganizers();
  const list = (Array.isArray(r) ? r : ((r as { data?: OrganizationDto[] }).data ?? [])).map(mapOrganization);
  upsertOrganizations(list);
  return list.map((o) => o.id);
}

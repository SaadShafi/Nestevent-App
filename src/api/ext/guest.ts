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
import { hydrateMyTickets, loadContract } from '@/api/sync';
import type { ConversationDto, EventDto, MessageAttachmentDto, MessageDto, NotificationDto, OrderDto, OrganizationDto, Schema, TicketDto, WaitlistEntryDto } from '@/api/types';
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

export function messagePreview(m: (Partial<MessageDto> & { attachmentKind?: string }) | null | undefined) {
  if (!m) return '';
  if (m.text) return m.text;
  // M2: conversation previews carry only `attachmentKind`.
  if (m.attachmentKind && !m.attachments?.length && !m.attachment) return m.attachmentKind === 'file' ? '📎 File' : m.attachmentKind === 'video' ? '🎥 Video' : '📷 Photo';
  const n = m.attachments?.length ?? (m.attachment ? 1 : 0);
  if (!n) return '';
  const first = m.attachments?.[0] ?? m.attachment;
  if (first?.kind === 'file') return n === 1 ? `📎 ${first.name ?? 'File'}` : `📎 ${n} Files`;
  if (first?.kind === 'video') return n === 1 ? '🎥 Video' : `📷 ${n} Media`;
  return n === 1 ? '📷 Photo' : `📷 ${n} Photos`;
}

export function mapConversation(c: ConversationDto): ChatConversation {
  const p = c.participant ?? {};
  const name = p.name || p.displayName || [p.firstName, p.lastName].filter(Boolean).join(' ') || 'Nest user';
  return {
    id: c.id,
    participantId: p.id ? ownId(p.id) : '',
    lastMessage: messagePreview(c.lastMessage),
    lastAt: c.lastMessage?.at ?? c.lastMessage?.createdAt ?? c.updatedAt,
    unread: c.unread ?? 0,
    participant: { name, firstName: p.firstName ?? name.split(' ')[0], avatar: p.avatar ?? '', online: p.online },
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

/** M5: GET/PATCH /notifications/preferences. `types` lists every type that can be muted. */
export type NotificationPrefs = { pushEnabled: boolean; notificationPrefs: Record<string, boolean>; types?: string[] };

export const notificationPrefsApi = {
  get: () => api.get<NotificationPrefs>('/notifications/preferences'),
  /** PATCH accepts only these two keys (anything else is a 400 VALIDATION_ERROR); `notificationPrefs` is merged server-side. */
  update: ({ pushEnabled, notificationPrefs }: { pushEnabled?: boolean; notificationPrefs?: Record<string, boolean> }) =>
    api.patch<NotificationPrefs>('/notifications/preferences', { pushEnabled, notificationPrefs }),
};

/** "post_liked" → "Post liked". */
export const humanizeType = (t: string) => t.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/**
 * Where a notification opens (deep-link ids live in `data`). Returns an expo-router href, `{ url }` for an
 * external link, or null when there is nothing to open. Covers every type of GET /notifications/types (C6);
 * there is no `order_paid` — guests get `ticket_confirmed` (C5).
 */
export function notificationTarget(n: AppNotification, role: 'guest' | 'organizer'): { pathname: string; params?: Record<string, string> } | { url: string } | null {
  const d = n.data ?? {};
  const ev = d.eventId;
  const eventPage = ev ? { pathname: '/event/[id]', params: { id: ev } } : null;
  switch (n.type) {
    case 'message_received':
      return d.conversationId ? { pathname: '/messages/[id]', params: { id: d.conversationId } } : { pathname: '/messages' };
    case 'ticket_confirmed':
    case 'complimentary_ticket':
    case 'ticket_transferred':
      if (d.ticketId) return { pathname: '/ticket/[id]', params: { id: d.ticketId } };
      return ev ? { pathname: '/event/[id]/ticket-order', params: { id: ev } } : null;
    case 'order_received':
      // M4: host sale alert.
      return ev && role === 'organizer' ? { pathname: '/organizer/event/[id]/orders', params: { id: ev } } : eventPage;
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
      // O4: `action=invited` carries `inviteId` (never the emailed token); joined / declined go to the owner.
      if (d.action === 'invited' || (!d.action && d.inviteId)) return { pathname: '/organizer/team/invitation', params: d.inviteId ? { inviteId: d.inviteId } : {} };
      return d.organizationId ? { pathname: '/organizer/organization/[id]', params: { id: d.organizationId } } : null;
    case 'withdrawal_held':
    case 'withdrawal_rejected':
    case 'withdrawal_paid':
    case 'withdrawal_failed':
    case 'deposit_approved':
    case 'deposit_rejected':
    case 'deposit_refunded':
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
    case 'event_access_changed':
    case 'sms_blast_completed':
    case 'sms_blast_reviewed':
      return ev && role === 'organizer' ? { pathname: '/organizer/event/[id]', params: { id: ev } } : null;
    case 'account':
      return d.organizationId && role === 'organizer' ? { pathname: '/organizer/organization/[id]', params: { id: d.organizationId } } : null;
    // followed_org_new_event, event_reminder / updated / cancelled, event_invite, waitlist_offer → the event.
    default:
      if (eventPage) return eventPage;
      if (d.url) return { url: d.url };
      return null;
  }
}

// ---------- Tickets / orders ----------

/**
 * Server reasons for POST /orders/:id/refund-request (RefundRequestDto). `other` needs a note. Fallback only:
 * T3 labels come from GET /meta/contract → `labels.refundReasons` (see `loadRefundReasons`).
 */
const FALLBACK_REFUND_REASONS: Record<RefundReasonCode, string> = {
  cannot_attend: "I can't attend",
  scheduling_conflict: 'Scheduling conflict',
  found_better_option: 'Found a better option',
  personal_emergency: 'Personal emergency',
  event_changed: 'Event date or time changed',
  event_cancelled: 'Event was cancelled',
  purchased_by_mistake: 'Purchased by mistake',
  other: 'Other',
};
export type RefundReasonCode = Schema<'RefundRequestDto'>['reason'];
export type RefundReason = { code: RefundReasonCode; label: string };

let refundLabels: Record<string, string> = FALLBACK_REFUND_REASONS;

/** Reason codes with their labels, in server order once the contract has loaded. */
export const refundReasons = (): RefundReason[] => Object.entries(refundLabels).map(([code, label]) => ({ code: code as RefundReasonCode, label }));

/** Loads the contract's refund reason labels (best effort; the fallback list stays otherwise). */
export async function loadRefundReasons() {
  try {
    const labels = (await loadContract()).labels?.refundReasons;
    if (labels && Object.keys(labels).length) refundLabels = labels;
  } catch {
    // Keep the fallback labels.
  }
  return refundReasons();
}

export const refundReasonLabel = (code: string | undefined) => (code ? (refundLabels[code] ?? code) : undefined);

/** POST /orders/:id/refund-request — T3: send the code (labels are rejected) and an optional `note` (≤500 chars). */
export const requestRefundRemote = (orderId: string, reason: RefundReasonCode, note?: string) =>
  api.post<OrderDto>(`/orders/${orderId}/refund-request`, { reason, note: note || undefined });

/** POST /tickets/:id/transfer — to an app user by id, email or phone. The QR is re-issued for the new owner. */
/** T2: resolves `{ok, recipient {id, name, avatar}, ticketId, transferredAt}`. */
export const transferTicketRemote = (ticketId: string, to: { userId?: string; email?: string; phone?: string }) => ticketsApi.transfer(ticketId, to);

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
/** `category` = public GET /events?category=. Everything but `following` works in browse mode (X15: the feed too). */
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

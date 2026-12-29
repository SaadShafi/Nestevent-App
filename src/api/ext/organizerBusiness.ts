/**
 * Organizer business calls (O6–O12): organization, verification, team, promo codes, tracking links, SMS,
 * boosts, deposits, door sales, dashboard and analytics. Every function here assumes `API_ENABLED`; screens
 * gate on it and keep their local-store behaviour in the offline (mock / E2E) build.
 *
 * DTO → app-model mappers live here too, so the existing screens keep rendering the same app types.
 */
import type { Boost, PromoCode, SmsBlast, TeamInvite, TeamMember, Ticket, TrackingLink, TrackingSource, Transaction } from '@/data/types';
import { useEventsStore } from '@/store/events.store';
import { useOrganizerStore } from '@/store/organizer.store';

import { api, newIdempotencyKey, type Paged } from '../client';
import { API_ENABLED } from '../config';
import { mapOrganization, mapTicket, toDollars } from '../mappers';
import { eventsApi } from '../services/events';
import { doorSalesApi } from '../services/scanning';
import { marketingApi, organizationsApi, teamApi, walletApi } from '../services/organizations';
import { mediaApi } from '../services/platform';
import { usersApi } from '../services/users';
import { hydrateMyOrganizations, loadTaxonomy, primaryOrganization } from '../sync';
import type {
  BoostDto,
  BoostPerformanceDto,
  DepositDto,
  OrganizationDto,
  OrganizationInput,
  OrgRole,
  PromoCodeDto,
  Schema,
  SmsBlastDto,
  SmsPreviewDto,
  TaxonomyEntryDto,
  TeamMemberDto,
  TicketDto,
  TrackingLinkDto,
  VerificationStatus,
} from '../types';

// ---------------------------------------------------------------------------------------------------------
// Extra DTOs (live OpenAPI)
// ---------------------------------------------------------------------------------------------------------

export type VerificationDto = {
  status: VerificationStatus;
  verified: boolean;
  note?: string;
  businessName?: string;
  website?: string;
  ownerIdDocumentUploaded: boolean;
  businessRegistrationUploaded: boolean;
  submittedAt?: string;
  decidedAt?: string;
  submissionCount: number;
  checklist: { key: string; label: string; required: boolean; done: boolean }[];
  missing: string[];
  canSubmit: boolean;
  history: { status: VerificationStatus; note?: string; at: string }[];
};

export type SeriesPointDto = Schema<'SeriesPointDto'>;

/** D5: `door {cash, card, total}`. */
export type SalesSummaryDto = Schema<'SalesSummaryDto'>;

export type TrackingPerformanceDto = TrackingLinkDto & {
  period: '7d' | '30d' | '90d' | 'all';
  periodLabel?: string;
  timezone?: string;
  fromDate?: string;
  toDate?: string;
  periodStats?: { clicks: number; orders: number; tickets: number; netSales: number; grossSales: number; conversion: number };
  /** OpenAPI says `string[]`; the mobile guide says `{ date, clicks }[]`. Both are handled. */
  clicksByDay?: (string | { date: string; clicks?: number; orders?: number; tickets?: number })[];
  deactivatedAt?: string;
};

export type SmsUsageDto = {
  dailySegmentCap: number;
  segmentsUsedToday: number;
  segmentsRemainingToday: number;
  capResetsAt: string;
  segmentCost: number;
  marketingBalance: number;
  marketingReserved: number;
  senderBlocked: boolean;
  senderBlockedReason?: string;
};

/** Fields the server adds on SMS campaigns beyond `SmsBlastDto` in types.ts. */
type SmsBlastFullDto = SmsBlastDto & { name?: string; text?: string; editable?: boolean; sendable?: boolean; dispatchedAt?: string; completedAt?: string; lastError?: string };

// ---------------------------------------------------------------------------------------------------------
// App models with the server-only extras (the screens render the same base types as in mock mode)
// ---------------------------------------------------------------------------------------------------------

export type OrgTeamMember = TeamMember & {
  kind?: 'member' | 'invite';
  status?: string;
  canSellAtDoor?: boolean;
  eventIds?: string[];
  inviteExpiresAt?: string;
  apiRole?: OrgRole;
};
export type OrgPromoCode = PromoCode & { appliesToTicketTypeIds?: string[]; orders?: number };
export type OrgTrackingLink = TrackingLink & { active?: boolean; deletable?: boolean; publishable?: boolean; orders?: number; campaign?: string };
export type OrgSmsStatus = SmsBlast['status'] | 'pending';
export type OrgSmsBlast = Omit<SmsBlast, 'status'> & {
  status: OrgSmsStatus;
  remote?: {
    rawStatus: SmsBlastDto['status'];
    counts: SmsBlastDto['counts'];
    estimatedCost: number;
    actualCost?: number;
    reviewReasons: string[];
    reviewNote?: string;
    sendable: boolean;
    cancellable: boolean;
    eventId?: string;
  };
};
export type OrgBoostStatus = Boost['status'] | 'pending';
export type OrgBoost = Omit<Boost, 'status'> & {
  status: OrgBoostStatus;
  remote?: {
    rawStatus: BoostDto['status'];
    durationDays: number;
    funding: 'wallet' | 'card';
    reviewNote?: string;
    startAt?: string;
    endAt?: string;
    cancellable: boolean;
    performance?: BoostReach;
  };
};
/** P6 boost reach with `revenue` in dollars. */
export type BoostReach = Omit<BoostPerformanceDto, 'revenue' | 'from' | 'to'> & { revenue: number };

// ---------------------------------------------------------------------------------------------------------
// Organization context
// ---------------------------------------------------------------------------------------------------------

/** Org id of the signed-in organizer (owner org first). Throws a user-facing error when there is none. */
export async function requireOrgId(preferred?: string | null): Promise<string> {
  if (preferred) return preferred;
  let org = primaryOrganization();
  if (!org) {
    await hydrateMyOrganizations().catch(() => undefined);
    org = primaryOrganization();
  }
  if (!org) throw new Error('Create an organization first');
  return org.id;
}

/** Organization that owns an event (falls back to the primary organization). */
export function orgIdForEvent(eventId?: string | null) {
  const ev = eventId ? useEventsStore.getState().events.find((e) => e.id === eventId) : undefined;
  return requireOrgId(ev?.organizationId);
}

let mineCache: { at: number; list: OrganizationDto[] } | null = null;
/** GET /organizations/me (short cache) — every org the user belongs to, with `myRole`. */
export async function myOrganizationsRemote(force = false) {
  if (!force && mineCache && Date.now() - mineCache.at < 30_000) return mineCache.list;
  const list = await organizationsApi.mine();
  mineCache = { at: Date.now(), list };
  return list;
}

// ---------- Taxonomy (org_type / org_category are keys) ----------
export function orgTaxonomy(): Promise<[TaxonomyEntryDto[], TaxonomyEntryDto[]]> {
  return Promise.all([loadTaxonomy('org_type'), loadTaxonomy('org_category')]);
}

// ---------- Media ----------
const EXT_MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', webp: 'image/webp', pdf: 'application/pdf' };
export const isRemoteUri = (uri: string) => /^https?:\/\//i.test(uri);

async function fileFromUri(uri: string) {
  const blob = await (await fetch(uri)).blob();
  const name = uri.split(/[?#]/)[0]!.split('/').pop() || 'photo.jpg';
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  return { uri, mimeType: blob.type || EXT_MIME[ext] || 'image/jpeg', size: blob.size, name };
}

/** Upload a picked local image and return its public URL; remote URLs are returned unchanged. */
export async function uploadImage(uri: string | null | undefined, purpose: 'org_logo' | 'org_cover') {
  if (!uri) return undefined;
  if (isRemoteUri(uri)) return uri;
  const r = await mediaApi.upload(await fileFromUri(uri), purpose);
  return r.publicUrl;
}

// ---------------------------------------------------------------------------------------------------------
// O6 Organization create / edit + verification
// ---------------------------------------------------------------------------------------------------------

export type OrgFormInput = {
  name: string;
  typeKey: string;
  categoryKeys: string[];
  description: string;
  email: string;
  phone: string;
  socials: { instagram?: string; x?: string; youtube?: string; snapchat?: string };
  location: { address?: string; city?: string; state?: string; country?: string; zipcode?: string };
  logoUri?: string | null;
  coverUri?: string | null;
};

const clean = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as Partial<T>;

/** Create or PATCH the organization; uploads logo / cover first. Puts the result into the catalog. */
export async function saveOrganizationRemote(id: string | null, f: OrgFormInput) {
  const [logo, cover] = await Promise.all([uploadImage(f.logoUri, 'org_logo'), uploadImage(f.coverUri, 'org_cover')]);
  const body: OrganizationInput = {
    name: f.name,
    type: f.typeKey,
    categories: f.categoryKeys,
    description: f.description,
    email: f.email || undefined,
    phone: f.phone || undefined,
    socials: clean(f.socials),
    location: clean(f.location),
    ...(logo ? { logo } : {}),
    ...(cover ? { cover } : {}),
  };
  const dto = id ? await organizationsApi.update(id, body) : await organizationsApi.create({ ...body, name: f.name, type: f.typeKey });
  mineCache = null;
  useEventsStore.getState().upsertOrganization(mapOrganization(dto));
  // Refresh `primaryOrganization()` so every organizer screen can resolve the new org id.
  await hydrateMyOrganizations().catch(() => undefined);
  return dto;
}

export const verificationApi = {
  get: (orgId: string) => api.get<VerificationDto>(`/organizations/${orgId}/verification`),
  save: (orgId: string, body: { businessName?: string; website?: string; ownerIdDocumentKey?: string; businessRegistrationKey?: string }) =>
    api.put<VerificationDto>(`/organizations/${orgId}/verification`, body),
  submit: (orgId: string) => api.post<VerificationDto>(`/organizations/${orgId}/verification/submit`),
  /** Private document upload (purpose `verification_document`); returns the storage key to save. */
  uploadDocument: async (uri: string) => {
    const file = await fileFromUri(uri);
    const p = await mediaApi.presign({ purpose: 'verification_document', contentType: file.mimeType, size: file.size, fileName: file.name });
    const { putToPresignedUrl } = await import('../client');
    await putToPresignedUrl(p.uploadUrl, file.uri, p.headers);
    await mediaApi.confirm(p.key).catch(() => undefined);
    return p.key;
  },
};

export const VERIFICATION_LABEL: Record<VerificationStatus, string> = {
  unverified: 'Not verified',
  pending: 'Verification in review',
  approved: 'Verified',
  rejected: 'Verification rejected',
  changes_requested: 'Changes requested',
  revoked: 'Verification revoked',
};

// ---------------------------------------------------------------------------------------------------------
// O7 Team members & invites
// ---------------------------------------------------------------------------------------------------------

const ROLE_LABEL: Record<OrgRole, TeamMember['role']> = { owner: 'Event Manager', event_manager: 'Event Manager', door_manager: 'Door Manager' };
export const roleKey = (r: TeamMember['role']): 'event_manager' | 'door_manager' => (r === 'Door Manager' ? 'door_manager' : 'event_manager');
const ROLE_DESC: Record<OrgRole, string> = { owner: 'Owner', event_manager: 'Events · Guests · Marketing', door_manager: 'Guest list · Scanner' };

export function mapTeamMember(m: TeamMemberDto): OrgTeamMember {
  const invite = m.kind === 'invite';
  return {
    id: m.id,
    name: m.name,
    avatar: m.avatar ?? '',
    role: ROLE_LABEL[m.role] ?? 'Event Manager',
    roleDescription: invite ? `Invite pending · ${ROLE_DESC[m.role]}` : ROLE_DESC[m.role],
    phone: m.phone || '—',
    email: m.email || '—',
    eventId: m.eventIds?.[0],
    kind: m.kind,
    status: m.status,
    canSellAtDoor: m.canSellAtDoor,
    eventIds: m.eventIds ?? [],
    inviteExpiresAt: m.inviteExpiresAt,
    apiRole: m.role,
  };
}

/** GET members (active + pending invites) into the organizer store. The owner row is not listed. */
export async function syncTeam(orgId?: string) {
  const id = await requireOrgId(orgId);
  const list = await teamApi.members(id);
  useOrganizerStore.setState({ team: list.filter((m) => m.role !== 'owner').map(mapTeamMember) });
  return id;
}

export type MemberInput = { name: string; email: string; phone?: string; role: TeamMember['role']; eventIds?: string[]; canSellAtDoor?: boolean; isPointOfContact?: boolean };

/** Invites by email (72 h, single use). The member shows as "Invite pending" until accepted. */
export async function inviteMemberRemote(m: MemberInput, orgId?: string) {
  const id = await requireOrgId(orgId);
  await api.post(`/organizations/${id}/members`, clean({ ...m, role: roleKey(m.role), eventIds: m.eventIds ?? [] }));
  await syncTeam(id);
}

export async function updateMemberRemote(memberId: string, m: Partial<MemberInput>, orgId?: string) {
  const id = await requireOrgId(orgId);
  await teamApi.update(id, memberId, clean({ ...m, role: m.role ? roleKey(m.role) : undefined }) as never);
  await syncTeam(id);
}

/** Members are removed; pending invites are revoked. */
export async function removeMemberRemote(member: OrgTeamMember, orgId?: string) {
  const id = await requireOrgId(orgId);
  if (member.kind === 'invite') await teamApi.revokeInvite(id, member.id);
  else await teamApi.remove(id, member.id);
  useOrganizerStore.setState((s) => ({ team: s.team.filter((t) => t.id !== member.id) }));
}

export async function resendInviteRemote(inviteId: string, orgId?: string) {
  const id = await requireOrgId(orgId);
  await teamApi.resendInvite(id, inviteId);
  await syncTeam(id).catch(() => undefined);
}

/** O4: invitations for the signed-in user (in-app; push `team_invite` carries `inviteId`). */
export const myTeamInvitesRemote = () => usersApi.teamInvites();

/** After joining a team: reload my organizations (bypassing the cache) and Door Manager access. */
export async function refreshMyMemberships() {
  await myOrganizationsRemote(true).catch(() => undefined);
  await Promise.allSettled([hydrateMyOrganizations(), syncDoorAccess()]);
}

export async function acceptTeamInviteRemote(inviteId: string) {
  const r = await usersApi.acceptTeamInvite(inviteId);
  await refreshMyMemberships();
  return r;
}

export const declineTeamInviteRemote = (inviteId: string) => usersApi.declineTeamInvite(inviteId);

/** O5: the viewer's role in an organization (`myMembership` on GET /organizations/me, `myRole` as fallback). */
export const memberRole = (o: OrganizationDto): OrgRole | null => o.myMembership?.role ?? o.myRole ?? null;

/**
 * Door Manager access in API mode: organizations where I'm a Door Manager become accepted "invitations" so
 * Door Manager mode (Home / Events / Settings) lists their events. O5: an account that only has Door Manager
 * roles cannot open the host dashboard, so it is locked into Door Manager mode (`doorOnly`).
 */
export async function syncDoorAccess() {
  const mine = await myOrganizationsRemote();
  const doorOrgs = mine.filter((o) => memberRole(o) === 'door_manager');
  const managesAny = mine.some((o) => memberRole(o) === 'owner' || memberRole(o) === 'event_manager');
  const invites: TeamInvite[] = await Promise.all(
    doorOrgs.map(async (o) => {
      // An empty `eventIds` scope means every event of the organization.
      const assigned = o.myMembership?.eventIds ?? [];
      const events = assigned.length
        ? assigned
        : await eventsApi
            .ofOrganization(o.id, { limit: 100 })
            .then((p) => p.data.map((e) => e.id))
            .catch(() => useEventsStore.getState().events.filter((e) => e.organizationId === o.id).map((e) => e.id));
      return { id: `org_${o.id}`, inviterName: o.name, organizationId: o.id, role: 'Door Manager' as const, eventIds: events, at: o.createdAt, status: 'accepted' as const };
    }),
  );
  useEventsStore.setState((s) => {
    const known = new Set(s.organizations.map((x) => x.id));
    const add = doorOrgs.filter((o) => !known.has(o.id)).map(mapOrganization);
    return add.length ? { organizations: [...s.organizations, ...add] } : s;
  });
  const doorOnly = invites.length > 0 && !managesAny;
  useOrganizerStore.setState((s) => ({ teamInvites: invites, doorOnly, doorMode: doorOnly || (s.doorMode && invites.length > 0) }));
  return { invites, managesAny };
}

// ---------------------------------------------------------------------------------------------------------
// O8 Promo codes
// ---------------------------------------------------------------------------------------------------------

function ticketNames(eventId: string, ids: string[]) {
  const ev = useEventsStore.getState().events.find((e) => e.id === eventId);
  return ids.map((id) => ev?.ticketTypes.find((t) => t.id === id)?.name).filter(Boolean).join(' · ');
}

export function mapPromo(p: PromoCodeDto): OrgPromoCode {
  const s = (p.stats ?? {}) as { uses?: number; orders?: number; revenue?: number; discounts?: number; conversion?: number };
  const selected = p.appliesToTicketTypeIds ?? [];
  return {
    id: p.id,
    code: p.code,
    discountType: p.discountType,
    value: p.discountType === 'fixed' ? toDollars(p.value) : p.value,
    appliesTo: selected.length ? 'Selected ticket types' : 'All tickets',
    eligible: selected.length ? ticketNames(p.eventId, selected) || `${selected.length} ticket types` : 'All tickets',
    usageLimit: p.usageLimit ?? 0,
    perUserLimit: p.perUserLimit ?? 0,
    starts: p.startsAt ?? p.createdAt,
    expires: p.expiresAt ?? p.startsAt ?? p.createdAt,
    uses: s.uses ?? 0,
    revenue: toDollars(s.revenue),
    discounts: toDollars(s.discounts),
    conversion: s.conversion ?? 0,
    active: p.status === 'active',
    eventId: p.eventId,
    appliesToTicketTypeIds: selected,
    orders: s.orders,
  };
}

const upsert = <T extends { id: string }>(list: T[], item: T) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list]);

export async function syncPromoCodes(eventId?: string) {
  const orgId = await orgIdForEvent(eventId);
  const res = await marketingApi.promoCodes(orgId, { eventId, limit: 100 });
  const mapped = res.data.map(mapPromo);
  useOrganizerStore.setState((s) => ({
    // Event-scoped refresh keeps other events' codes; the full list replaces everything.
    promoCodes: eventId ? [...mapped, ...s.promoCodes.filter((p) => p.eventId !== eventId)] : mapped,
  }));
}

export async function refreshPromo(id: string) {
  const p = mapPromo(await marketingApi.promo(id));
  useOrganizerStore.setState((s) => ({ promoCodes: upsert(s.promoCodes, p) }));
  return p;
}

export type PromoInput = {
  code: string;
  discountType: 'percentage' | 'fixed';
  /** Percent, or dollars for fixed (converted to cents here). */
  value: number;
  appliesToTicketTypeIds: string[];
  usageLimit: number;
  perUserLimit: number;
  startsAt: string;
  expiresAt: string;
};
const promoBody = (p: PromoInput) => ({ ...p, value: p.discountType === 'fixed' ? Math.round(p.value * 100) : p.value });

/** 409 PROMO_CODE_EXISTS when the code is already used on this event (case-insensitive). */
export async function createPromoRemote(eventId: string, p: PromoInput) {
  const orgId = await orgIdForEvent(eventId);
  const promo = mapPromo(await marketingApi.createPromo(orgId, { ...promoBody(p), eventId }));
  useOrganizerStore.setState((s) => ({ promoCodes: upsert(s.promoCodes, promo) }));
  return promo;
}

export async function updatePromoRemote(id: string, p: PromoInput) {
  const promo = mapPromo(await marketingApi.updatePromo(id, promoBody(p) as never));
  useOrganizerStore.setState((s) => ({ promoCodes: upsert(s.promoCodes, promo) }));
  return promo;
}

export async function togglePromoRemote(id: string, active: boolean) {
  const promo = mapPromo(await (active ? marketingApi.pausePromo(id) : marketingApi.resumePromo(id)));
  useOrganizerStore.setState((s) => ({ promoCodes: upsert(s.promoCodes, promo) }));
  return promo;
}

export async function deletePromoRemote(id: string) {
  await marketingApi.deletePromo(id);
  useOrganizerStore.setState((s) => ({ promoCodes: s.promoCodes.filter((p) => p.id !== id) }));
}

// ---------------------------------------------------------------------------------------------------------
// O8 Tracking links
// ---------------------------------------------------------------------------------------------------------

const SOURCES: TrackingSource[] = ['instagram', 'tiktok', 'snapchat', 'facebook', 'x', 'youtube', 'email', 'sms', 'website', 'influencer', 'qr', 'other'];
const asSource = (v?: string): TrackingSource => (SOURCES.includes(v as TrackingSource) ? (v as TrackingSource) : 'other');

export function mapTrackingLink(l: TrackingLinkDto & { deactivatedAt?: string }): OrgTrackingLink {
  const s = l.stats ?? ({} as TrackingLinkDto['stats']);
  return {
    id: l.id,
    name: l.campaign,
    campaign: l.campaign,
    // P4: `channel` is the source; links made before it existed are `other` and kept the source in `label`.
    source: asSource(l.channel && l.channel !== 'other' ? l.channel : l.label),
    eventId: l.eventId,
    url: (l.url ?? '').replace(/^https?:\/\//, ''),
    createdAt: l.createdAt,
    lastActivityAt: l.lastActivityAt ?? undefined,
    clicks: s.clicks ?? 0,
    sales: s.tickets ?? 0,
    revenue: toDollars(s.netRevenue ?? s.revenue),
    conversion: s.conversion ?? 0,
    orders: s.orders ?? 0,
    active: l.active,
    deletable: l.deletable,
    publishable: l.publishable && !!l.url,
  };
}

export async function syncTrackingLinks(eventId: string) {
  const orgId = await orgIdForEvent(eventId);
  const res = await marketingApi.trackingLinks(orgId, { eventId, limit: 100 });
  const mapped = res.data.map(mapTrackingLink);
  useOrganizerStore.setState((s) => ({ trackingLinks: [...mapped, ...s.trackingLinks.filter((l) => l.eventId !== eventId)] }));
  const totals = (res.pagination as Paged<unknown>['pagination'] & { totals?: { clicks?: number; orders?: number; tickets?: number; revenue?: number; conversion?: number } }).totals;
  return totals ? { clicks: totals.clicks ?? 0, sales: totals.tickets ?? 0, revenue: toDollars(totals.revenue), conversion: totals.conversion ?? 0 } : null;
}

/** Campaign names are unique per event (case-insensitive). */
export async function createTrackingLinkRemote(eventId: string, name: string, source: TrackingSource) {
  const orgId = await orgIdForEvent(eventId);
  const body = { eventId, campaign: name, channel: source } as Parameters<typeof marketingApi.createTrackingLink>[1];
  const link = mapTrackingLink(await marketingApi.createTrackingLink(orgId, body));
  useOrganizerStore.setState((s) => ({ trackingLinks: upsert(s.trackingLinks, link) }));
  return link;
}

/** P3: rename and/or change the channel (409 when the name is taken on this event). */
export async function updateTrackingLinkRemote(id: string, patch: { name?: string; source?: TrackingSource }) {
  const link = mapTrackingLink(await marketingApi.updateTrackingLink(id, { campaign: patch.name, channel: patch.source }));
  useOrganizerStore.setState((s) => ({ trackingLinks: upsert(s.trackingLinks, link) }));
  return link;
}

export async function trackingPerformance(id: string, period: '7d' | '30d' | '90d' | 'all') {
  const dto = (await marketingApi.trackingLink(id, period)) as unknown as TrackingPerformanceDto;
  const link = mapTrackingLink(dto);
  useOrganizerStore.setState((s) => ({ trackingLinks: upsert(s.trackingLinks, link) }));
  return { link, dto };
}

export async function setTrackingLinkActive(id: string, active: boolean) {
  const link = mapTrackingLink(await (active ? marketingApi.activateTrackingLink(id) : marketingApi.deactivateTrackingLink(id)));
  useOrganizerStore.setState((s) => ({ trackingLinks: upsert(s.trackingLinks, link) }));
  return link;
}

/** 409 TRACKING_LINK_HAS_SALES → the caller offers Deactivate instead. */
export async function deleteTrackingLinkRemote(id: string) {
  await marketingApi.deleteTrackingLink(id);
  useOrganizerStore.setState((s) => ({ trackingLinks: s.trackingLinks.filter((l) => l.id !== id) }));
}

// ---------------------------------------------------------------------------------------------------------
// O8 SMS campaigns
// ---------------------------------------------------------------------------------------------------------

const SMS_AUDIENCE: Record<SmsBlastDto['audience'], string> = { current: 'Current attendees', past: 'Past attendees', both: 'Both' };
export const SMS_REVIEW_REASON: Record<string, string> = {
  first_campaign: 'First campaign',
  recipient_threshold: 'Large audience',
  shortened_link: 'Shortened link',
  unapproved_link_domain: 'Link domain needs approval',
  review_phrase: 'Phrase needs review',
};
export const smsStatusLabel = (s: SmsBlastDto['status']) =>
  ({ pending_review: 'Pending review', queued: 'Queued', sending: 'Sending', completed: 'Completed', failed: 'Failed', rejected: 'Rejected', cancelled: 'Cancelled' })[s] ?? s;

export function mapSms(b: SmsBlastFullDto): OrgSmsBlast {
  const text = b.text ?? b.message;
  const eventTitle = b.eventId ? useEventsStore.getState().events.find((e) => e.id === b.eventId)?.title : undefined;
  return {
    id: b.id,
    title: b.name || (text.length > 42 ? `${text.slice(0, 42).trim()}…` : text),
    message: b.message,
    sentAt: b.dispatchedAt ?? b.createdAt,
    status: b.view === 'pending' ? 'pending' : b.view,
    audience: SMS_AUDIENCE[b.audience] ?? b.audience,
    scope: b.scope === 'all' ? 'All events' : (eventTitle ?? 'One event'),
    consentFilter: 'Consented contacts only',
    recipients: b.recipientCount,
    remote: {
      rawStatus: b.status,
      counts: b.counts,
      estimatedCost: toDollars(b.estimatedCost),
      actualCost: b.actualCost != null ? toDollars(b.actualCost) : undefined,
      reviewReasons: b.reviewReasons ?? [],
      reviewNote: b.reviewNote,
      sendable: !!b.sendable,
      cancellable: b.status === 'pending_review' || b.status === 'queued',
      eventId: b.eventId,
    },
  };
}

export async function syncSmsBlasts() {
  const orgId = await requireOrgId();
  const views = ['pending', 'active', 'completed', 'rejected'] as const;
  const pages = await Promise.all(views.map((view) => marketingApi.smsBlasts(orgId, { view, limit: 50 } as never)));
  useOrganizerStore.setState({ smsBlasts: pages.flatMap((p) => p.data.map((b) => mapSms(b as SmsBlastFullDto))) });
}

export type SmsAudience = { scope: 'event' | 'all'; audience: 'current' | 'past' | 'both'; eventId?: string };

export async function smsPreview(a: SmsAudience, message?: string): Promise<SmsPreviewDto> {
  const orgId = await requireOrgId();
  return marketingApi.smsPreview(orgId, { ...a, message: message || undefined });
}

export const smsUsage = async () => (await marketingApi.smsUsage(await requireOrgId())) as unknown as SmsUsageDto;

/** Flagged campaigns go to `pending_review`; others reserve funds and start sending. P7: `name` is optional. */
export async function createSmsRemote(a: SmsAudience, message: string, name?: string) {
  const orgId = await requireOrgId();
  const body = { ...a, message, ...(name ? { name } : {}) } as Parameters<typeof marketingApi.createSms>[1];
  const blast = mapSms((await marketingApi.createSms(orgId, body)) as SmsBlastFullDto);
  useOrganizerStore.setState((s) => ({ smsBlasts: upsert(s.smsBlasts, blast) }));
  return blast;
}

export async function smsActionRemote(id: string, action: 'cancel' | 'send') {
  const blast = mapSms((await (action === 'cancel' ? marketingApi.cancelSms(id) : marketingApi.sendSms(id))) as SmsBlastFullDto);
  useOrganizerStore.setState((s) => ({ smsBlasts: upsert(s.smsBlasts, blast) }));
  return blast;
}

// ---------------------------------------------------------------------------------------------------------
// O9 Boosts
// ---------------------------------------------------------------------------------------------------------

const BOOST_TAB: Record<BoostDto['status'], OrgBoostStatus> = {
  pending_payment: 'pending',
  pending_review: 'pending',
  scheduled: 'active',
  active: 'active',
  completed: 'boosted',
  stopped: 'boosted',
  rejected: 'rejected',
  failed: 'rejected',
  cancelled: 'rejected',
};
export const boostStatusLabel = (s: BoostDto['status']) =>
  ({
    pending_payment: 'Awaiting payment',
    pending_review: 'Pending review',
    scheduled: 'Scheduled',
    active: 'Active',
    completed: 'Completed',
    stopped: 'Stopped',
    rejected: 'Rejected',
    failed: 'Payment failed',
    cancelled: 'Cancelled',
  })[s] ?? s;

const mapReach = (p: BoostPerformanceDto): BoostReach => ({
  impressions: p.impressions,
  clicks: p.clicks,
  orders: p.orders,
  tickets: p.tickets,
  conversion: p.conversion,
  revenue: toDollars(p.revenue),
});

export function mapBoost(b: BoostDto): OrgBoost {
  return {
    id: b.id,
    eventId: b.eventId,
    duration: `${b.durationDays} ${b.durationDays === 1 ? 'Day' : 'Days'}`,
    budget: toDollars(b.amount),
    start: b.startMode === 'scheduled' ? 'Schedule' : 'Immediately',
    status: BOOST_TAB[b.status] ?? 'pending',
    createdAt: b.createdAt,
    remote: {
      rawStatus: b.status,
      durationDays: b.durationDays,
      funding: b.funding,
      reviewNote: b.reviewNote,
      startAt: b.startAt,
      endAt: b.endAt,
      cancellable: b.status === 'pending_payment' || b.status === 'pending_review' || b.status === 'scheduled',
      performance: b.performance ? mapReach(b.performance) : undefined,
    },
  };
}

/** Boosts into the store; returns the P6 org totals (`spent` and `revenue` in dollars), or null if that call failed. */
export async function syncBoosts() {
  const orgId = await requireOrgId();
  const [res, summary] = await Promise.all([marketingApi.boosts(orgId, { limit: 100 }), marketingApi.boostsSummary(orgId).catch(() => null)]);
  useOrganizerStore.setState({ boosts: res.data.map(mapBoost) });
  return summary ? { total: summary.total, active: summary.active, pending: summary.pending, spent: toDollars(summary.spent), reach: mapReach(summary.performance) } : null;
}

/** Fixed packages (dollars). Replaces the free budget field. */
export async function boostPackages() {
  const r = await marketingApi.boostPackages();
  return r.packages.map((p) => ({ days: p.days, price: toDollars(p.price) }));
}

/**
 * Buys a boost. Wallet funding reserves the marketing balance; card funding returns a Stripe clientSecret
 * which the caller pays with `collectPayment()`. Either way the boost waits for admin review.
 */
export async function createBoostRemote(
  args: { eventId: string; durationDays: number; funding: 'wallet' | 'card'; startMode: 'immediately' | 'scheduled'; startAt?: string },
  idempotencyKey = newIdempotencyKey(),
) {
  const orgId = await orgIdForEvent(args.eventId);
  const dto = await marketingApi.createBoost(orgId, args as Parameters<typeof marketingApi.createBoost>[1], idempotencyKey);
  useOrganizerStore.setState((s) => ({ boosts: upsert(s.boosts, mapBoost(dto)) }));
  return dto;
}

export async function cancelBoostRemote(id: string) {
  const b = mapBoost(await marketingApi.cancelBoost(id));
  useOrganizerStore.setState((s) => ({ boosts: upsert(s.boosts, b) }));
  return b;
}

/** Payment config (publishable key) for boosts / deposits when the create call didn't return one. */
export async function publishableKey(): Promise<string | null> {
  try {
    const cfg = await api.get<{ enabled?: boolean; publishableKey?: string | null }>('/payments/config', { auth: 'none' });
    return cfg.publishableKey ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------
// O11 Marketing deposits
// ---------------------------------------------------------------------------------------------------------

const DEPOSIT_LABEL: Record<DepositDto['status'], string> = {
  payment_pending: 'Awaiting payment',
  pending_review: 'Pending review',
  approved: 'Approved',
  rejected: 'Rejected',
  refund_pending: 'Refund pending',
  refunded: 'Refunded',
  refund_failed: 'Refund failed',
  payment_failed: 'Payment failed',
};
export function depositToTx(d: DepositDto): Transaction {
  const pending = d.status === 'payment_pending' || d.status === 'pending_review' || d.status === 'refund_pending';
  return { id: `dep_${d.id}`, name: 'Marketing deposit', avatar: '', role: DEPOSIT_LABEL[d.status] ?? d.status, amount: toDollars(d.amount), at: d.createdAt, status: pending ? 'pending' : 'completed' };
}

export async function depositsRemote() {
  const orgId = await requireOrgId();
  return (await walletApi.deposits(orgId, { limit: 50 })).data;
}

/** POST /deposits (min $5, owner only) → returns the Stripe clientSecret to pay. */
export async function createDepositRemote(dollars: number, idempotencyKey = newIdempotencyKey()) {
  const orgId = await requireOrgId();
  return walletApi.deposit(orgId, Math.round(dollars * 100), idempotencyKey);
}

// ---------------------------------------------------------------------------------------------------------
// O10 Door sales
// ---------------------------------------------------------------------------------------------------------

export const salesSummary = (eventId: string) => api.get<SalesSummaryDto>(`/events/${eventId}/sales-summary`);

/** One past door sale (X5) with money in dollars. */
export type DoorSaleRow = {
  id: string;
  orderNumber: string;
  tender: 'cash' | 'card';
  amount: number;
  ticketCount: number;
  holderName?: string;
  operatorName?: string;
  createdAt: string;
};

/** GET /events/:id/door-sales — newest first, paged. */
export async function doorSalesHistory(eventId: string, page: number, limit = 20) {
  const res = await doorSalesApi.list(eventId, { page, limit });
  const rows: DoorSaleRow[] = res.data.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    tender: o.tender,
    amount: toDollars(o.amountCollected),
    ticketCount: o.ticketCount,
    holderName: o.holderName,
    operatorName: o.operator?.name,
    createdAt: o.createdAt,
  }));
  return { rows, hasMore: res.pagination.page < res.pagination.totalPages };
}

/** Door sale tickets kept in memory for the "Ticket Issued" screen (they are not part of the organizer's own tickets). */
const issuedCache = new Map<string, Ticket[]>();
export const issuedTickets = (saleId: string) => issuedCache.get(saleId) ?? [];

export async function doorQuote(eventId: string, lines: { ticketTypeId: string; qty: number }[]) {
  const q = await doorSalesApi.quote(eventId, lines);
  return { ...q, totalDollars: toDollars(q.total) };
}

/** EVT-08: `amountCollected` (cents) must equal the quote total; card needs the terminal receipt number. */
export async function sellAtDoorRemote(
  eventId: string,
  args: { lines: { ticketTypeId: string; qty: number }[]; tender: 'cash' | 'card'; amountCollected: number; receiptReference?: string; buyerName?: string },
  idempotencyKey: string,
) {
  const res = await doorSalesApi.sell(
    eventId,
    {
      lines: args.lines,
      tender: args.tender,
      amountCollected: args.amountCollected,
      receiptReference: args.receiptReference || undefined,
      buyer: args.buyerName ? { name: args.buyerName } : undefined,
    },
    idempotencyKey,
  );
  const tickets = res.tickets.map((t: TicketDto) => ({ ...mapTicket(t), doorSale: { payment: res.order.tender } }));
  issuedCache.set(res.order.id, tickets);
  return { saleId: res.order.id, tickets, replayed: res.replayed, orderNumber: res.order.orderNumber };
}

/** Door Sales settings (enable, ticket types, tender) on the event. */
export async function saveDoorSalesSettings(eventId: string, s: { enabled: boolean; ticketTypeIds: string[]; tender: 'cash' | 'card' | 'both' }) {
  return eventsApi.update(eventId, { doorSales: s });
}

// ---------------------------------------------------------------------------------------------------------
// O12 Dashboard & analytics
// ---------------------------------------------------------------------------------------------------------

export async function dashboardRemote(orgId?: string) {
  return organizationsApi.dashboard(await requireOrgId(orgId));
}

export type AnalyticsRange = { from: string; to: string; granularity?: 'day' | 'month' };

/** `YYYY-MM-DD` range ending today. */
export function lastDays(days: number): AnalyticsRange {
  const to = new Date();
  const from = new Date(to.getTime() - (days - 1) * 86_400_000);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  return { from: iso(from), to: iso(to), granularity: days > 92 ? 'month' : 'day' };
}

export async function orgAnalyticsRemote(range: AnalyticsRange, orgId?: string) {
  return organizationsApi.analytics(await requireOrgId(orgId), range);
}

export const eventAnalyticsRemote = (eventId: string, range: AnalyticsRange) => eventsApi.analytics(eventId, range);

/** Daily stats CSV for the range (one event, or the whole organization). */
export async function analyticsCsvRemote(range: AnalyticsRange, eventId?: string | null) {
  const orgId = await orgIdForEvent(eventId);
  return organizationsApi.analyticsCsv(orgId, { ...range, eventId: eventId ?? undefined });
}

export { API_ENABLED };

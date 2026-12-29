/**
 * Bridges the REST API into the existing zustand stores. Screens call these only when `API_ENABLED`;
 * without `EXPO_PUBLIC_API_URL` the app keeps running on the bundled mock data.
 */
import type { User } from '@/data/types';
import { hasLocationPermission, isLocationError, locate } from '@/lib/location';
import { useAuthStore } from '@/store/auth.store';
import { useEventsStore } from '@/store/events.store';
import { useTicketsStore } from '@/store/tickets.store';

import { API_ENABLED } from './config';
import { ApiError, errorMessage, isApiError } from './errors';
import { mapEvent, mapOrder, mapOrganization, mapTicket, mapUser, setSelfId, setTaxonomyLabels, toCents } from './mappers';
import { authApi } from './services/auth';
import { eventsApi } from './services/events';
import { ordersApi, ticketsApi } from './services/orders';
import { marketingApi, organizationsApi } from './services/organizations';
import { registerPushDevice } from './push';
import { connectRealtime } from './realtime';
import { discoveryApi, metaApi, taxonomyApi } from './services/platform';
import { usersApi } from './services/users';
import { currentTokens, loadTokens, onTokensChange, saveTokens } from './session';
import type { AuthResultDto, ContractDto, MeDto, OrgRole, TaxonomyEntryDto, TaxonomyKind } from './types';

/** Copy the signed-in account into the auth store. */
let selfHasPassword = true;
/** False for Google / Apple-only accounts — they delete their account without a password (A6). */
export const accountHasPassword = () => selfHasPassword;

/**
 * `signin` (login / register / social): the account's server mode decides the view. `refresh` (app start, Profile
 * tab, pull to refresh): the view the user is in stays as it is — a profile reload used to flip Organizer View back
 * to Guest View (or the reverse) whenever the server's preferred mode lagged behind a switch. `authenticate: false`
 * updates the profile without marking the session signed in (sign-up steps still pending).
 */
function applyMe(me: MeDto, opts: { mode?: 'signin' | 'refresh'; authenticate?: boolean } = {}) {
  const { mode = 'signin', authenticate = true } = opts;
  setSelfId(me.id);
  if (me.hasPassword != null) selfHasPassword = me.hasPassword;
  const user = mapUser(me);
  useAuthStore.setState((s) => {
    const role = mode === 'refresh' && s.role ? s.role : user.role;
    return {
    ...(authenticate ? { isAuthenticated: true, browseMode: false } : null),
    role,
    user: { ...s.user, ...user, role },
    interestsDone: (me.interests?.length ?? 0) > 0 || s.interestsDone,
    profileDone: true,
    ...serverLocation(me, s.locationLabel, s.coords),
    };
  });
  if (!useAuthStore.getState().locationLabel) void deviceLocationFallback();
}

/**
 * "Your location" from the profile (GET /users/me `location`). A local pick that already names the same city
 * (e.g. "Indio, California, USA" vs the server's "Indio, USA") is kept so the header doesn't flicker.
 */
function serverLocation(me: MeDto, label: string, coords: { latitude: number; longitude: number } | null) {
  const loc = me.location;
  const serverLabel = [loc?.city, loc?.country].filter(Boolean).join(', ');
  if (!serverLabel) return {};
  const serverCoords = loc?.lat != null && loc?.lng != null ? { latitude: loc.lat, longitude: loc.lng } : null;
  const sameCity = !!label && !!loc?.city && label.split(',')[0]!.trim().toLowerCase() === loc.city.trim().toLowerCase();
  if (sameCity) return coords || !serverCoords ? {} : { coords: serverCoords };
  return { locationLabel: serverLabel, coords: serverCoords };
}

let locatingDevice = false;
/** No profile location: use the device's, but only when permission was already granted (never prompts here, never saved). */
async function deviceLocationFallback() {
  if (locatingDevice) return;
  locatingDevice = true;
  try {
    if (!(await hasLocationPermission())) return;
    const res = await locate();
    if (isLocationError(res) || useAuthStore.getState().locationLabel) return;
    useAuthStore.setState({ locationLabel: res.label, coords: res.coords });
  } catch {
    // Stay on "Set location".
  } finally {
    locatingDevice = false;
  }
}

/**
 * Post-auth steps the server can require (A3/A4): verify email → verify phone → accept Terms → destination.
 * Register, login and the OTP / Terms screens all ask `nextAuthRoute()` where to go, so a step whose flag is
 * false is simply skipped.
 */
export type AuthFlow = {
  email: string;
  phone: string;
  emailRequired: boolean;
  phoneRequired: boolean;
  termsRequired: boolean;
  termsVersion: number | null;
  /** Where to land once every step is done. */
  done: string;
};
export type AuthRoute = { pathname: string; params?: Record<string, string> };

let flow: AuthFlow | null = null;
export const currentAuthFlow = () => flow;

function startFlow(r: AuthResultDto, done: string, fallback: { email?: string; phone?: string } = {}) {
  flow = {
    email: r.user.email ?? fallback.email ?? '',
    phone: r.user.phone ?? fallback.phone ?? '',
    emailRequired: r.emailVerificationRequired ?? !r.user.emailVerified,
    phoneRequired: r.phoneVerificationRequired ?? false,
    termsRequired: r.termsAcceptanceRequired,
    termsVersion: r.currentTermsVersion ?? null,
    done,
  };
}

/** Mark one step finished (called by the OTP / Terms screens). */
export function completeAuthStep(step: 'email' | 'phone' | 'terms') {
  if (!flow) return;
  if (step === 'email') flow.emailRequired = false;
  if (step === 'phone') flow.phoneRequired = false;
  if (step === 'terms') flow.termsRequired = false;
}

export const hasPendingAuthSteps = () => !!flow && (flow.emailRequired || flow.phoneRequired || flow.termsRequired);

/** The next screen of the current auth flow, or `fallback` when there is no flow (e.g. after an app restart). */
export function nextAuthRoute(fallback = '/'): AuthRoute {
  const f = flow;
  if (!f) return { pathname: fallback };
  if (f.emailRequired) return { pathname: '/(auth)/otp', params: { email: f.email, flow: 'register' } };
  if (f.phoneRequired && f.phone) return { pathname: '/(auth)/otp', params: { phone: f.phone, flow: 'phone' } };
  if (f.termsRequired) return { pathname: '/settings/terms', params: { gate: '1', version: String(f.termsVersion ?? ''), next: f.done } };
  flow = null;
  return { pathname: f.done };
}

/** Signs in; afterwards ask `hasPendingAuthSteps()` / `nextAuthRoute()` (the final step lands on `/`, which routes by role). */
export async function signInRemote(email: string, password: string) {
  const r = await authApi.login(email.trim().toLowerCase(), password);
  applyMe(r.user);
  await awaitOrganizerOrganizations();
  void hydrateAll();
  startFlow(r, '/', { email });
  // The code from sign-up may have expired — send a fresh one before showing the OTP screen.
  if (flow?.emailRequired) void authApi.resendVerification(flow.email).catch(() => undefined);
  return r;
}

/**
 * Sign in / sign up with Apple or Google (native SDK → ID token → /auth/social/*). Returns `null` if the user
 * cancelled. A new account goes through the same steps as registration (interests, phone, Terms).
 */
export async function socialSignInRemote(provider: 'apple' | 'google') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const social = require('@/lib/socialAuth') as typeof import('@/lib/socialAuth');
  const mode = useAuthStore.getState().role === 'organizer' ? 'host' : 'guest';
  let r: AuthResultDto;
  if (provider === 'apple') {
    const c = await social.signInWithApple();
    if (!c) return null;
    r = await authApi.socialApple(c.identityToken, mode, { firstName: c.firstName, lastName: c.lastName });
  } else {
    const idToken = await social.signInWithGoogle();
    if (!idToken) return null;
    r = await authApi.socialGoogle(idToken, mode);
  }
  // A new account isn't signed in until its sign-up steps are done (no brief signed-in state in between).
  applyMe(r.user, { authenticate: !r.isNew });
  if (!r.isNew) await awaitOrganizerOrganizations();
  void hydrateAll();
  if (r.isNew) {
    useAuthStore.setState({ interestsDone: false, profileDone: false });
    startFlow(r, '/(auth)/choose-interests');
  } else {
    startFlow(r, '/');
  }
  return r;
}

export async function registerRemote(input: { firstName: string; lastName: string; email: string; password: string; phone: string }) {
  const email = input.email.trim().toLowerCase();
  const r = await authApi.register({ ...input, email, mode: useAuthStore.getState().role === 'organizer' ? 'host' : 'guest' });
  // Registration signs in straight away; the verify steps run before the app opens.
  applyMe(r.user, { authenticate: false });
  useAuthStore.setState({ isAuthenticated: false, interestsDone: false, profileDone: false, pendingEmail: email });
  startFlow(r, '/(auth)/choose-interests', { email, phone: input.phone });
  return r;
}

/** Apply a fresh profile returned by a verify endpoint (e.g. phone `link` → `phoneVerified: true`). */
export function applyProfile(me: MeDto) {
  applyMe(me, { mode: 'refresh', authenticate: false });
}

// ---------- Taxonomy (E8: interests and categories are keys; show labels) ----------
const taxonomyCache = new Map<TaxonomyKind, Promise<TaxonomyEntryDto[]>>();
export function loadTaxonomy(kind: TaxonomyKind) {
  let p = taxonomyCache.get(kind);
  if (!p) {
    p = taxonomyApi.list(kind).then((list) => [...list].sort((a, b) => a.sortOrder - b.sortOrder));
    p.catch(() => taxonomyCache.delete(kind));
    taxonomyCache.set(kind, p);
  }
  return p;
}

// ---------- Client contract (GET /meta/contract → display text for codes) ----------
let contractPromise: Promise<ContractDto> | undefined;
export function loadContract() {
  if (!contractPromise) {
    contractPromise = metaApi.contract();
    contractPromise.catch(() => (contractPromise = undefined));
  }
  return contractPromise;
}

/** Used only until /meta/contract has loaded (or if it fails). The server's labels win. */
const FALLBACK_LABELS = {
  deletionBlockers: {
    owns_published_events: 'Your organization has upcoming published events. Cancel them or wait until they end.',
    unsettled_orders: 'You have an order waiting for payment. Complete or cancel it first.',
    open_disputes: 'A payment dispute is still open.',
    pending_withdrawals: 'A withdrawal is still being processed.',
    nonzero_balance: 'Your organization wallet still holds earnings (pending, available or on hold). Withdraw them or wait until they settle.',
    owed_balance: 'Your organization owes a balance that must be settled first.',
    marketing_balance: 'Your organization still has a marketing balance.',
  } as Record<string, string>,
  walletTransactionTypes: {
    'order.capture': 'Ticket sale',
    refund: 'Refund to buyer',
    'earnings.mature': 'Earnings now available',
    'debt.recover': 'Balance owed repaid from earnings',
    'dispute.loss': 'Chargeback (dispute lost)',
    'cancellation.processing_cost': 'Cancellation processing cost',
    'withdrawal.reserve': 'Withdrawal requested',
    'withdrawal.restore': 'Withdrawal cancelled (funds returned)',
    'withdrawal.transfer': 'Withdrawal sent to bank',
    'deposit.approve': 'Marketing deposit added',
    'marketing.reserve': 'Marketing funds reserved',
    'marketing.charge': 'Marketing spend',
    'marketing.release': 'Marketing funds released',
    'marketing.card_charge': 'Boost paid by card',
    'provider.fee': 'Payment provider fee',
  } as Record<string, string>,
};
let contractLabels: ContractDto['labels'] = {};
/** Display text for a deletion blocker or wallet transaction type; the raw code only when unknown. */
export function codeLabel(group: 'deletionBlockers' | 'walletTransactionTypes', code: string) {
  return contractLabels?.[group]?.[code] ?? FALLBACK_LABELS[group][code] ?? code;
}
/** Loads the contract labels (best effort). Call before rendering codes you want labelled. */
export async function ensureContractLabels() {
  try {
    contractLabels = (await loadContract()).labels ?? {};
  } catch {
    // Fallback labels stay in use.
  }
}

/** A6: check blockers before showing the delete button. Resolves to a message when deletion is blocked. */
export async function deletionBlockedReason(): Promise<string | undefined> {
  const [d] = await Promise.all([usersApi.deletionStatus(), ensureContractLabels()]);
  const b = d.blockers ?? [];
  if (!b.length) return undefined;
  return `Your account can't be deleted yet:\n\n${b.map((x) => `• ${codeLabel('deletionBlockers', x)}`).join('\n')}`;
}

/** Same message for a 409 DELETION_BLOCKED error's `details.blockers`. */
export function deletionBlockersMessage(blockers: string[]) {
  return `Your account can't be deleted yet:\n\n${blockers.map((x) => `• ${codeLabel('deletionBlockers', x)}`).join('\n')}`;
}

// ---------- Server search (H1: typed /discovery/search/* + tonight) ----------
const SEARCH_LIMIT = 20;
/** One page of ids / items plus whether another page exists. */
export type SearchPage<T> = { items: T[]; hasMore: boolean };
const hasMore = (p: { page: number; totalPages: number }) => p.page < p.totalPages;

/** GET /discovery/search/events — upcoming events (lat+lng together limit to 100 km); merges into the catalog, returns ids. */
export async function searchEventsRemote(q: string, page = 1, coords?: { lat: number; lng: number } | null): Promise<SearchPage<string>> {
  const r = await discoveryApi.searchEvents({ q: q.trim(), page, limit: SEARCH_LIMIT, lat: coords?.lat, lng: coords?.lng });
  const mapped = r.data.map(mapEvent);
  useEventsStore.setState((s) => ({ events: mergeEvents(s.events, mapped) }));
  return { items: mapped.map((e) => e.id), hasMore: hasMore(r.pagination) };
}

/** Filter screen values, in app units (dollars, km). Undefined = no limit. */
export type EventFilterQuery = {
  q?: string;
  /** Local calendar day, YYYY-MM-DD. */
  date?: string;
  priceMin?: number;
  priceMax?: number;
  /** Centre for the distance band (lat+lng go together). */
  origin?: { lat: number; lng: number } | null;
  radiusMinKm?: number;
  radiusKm?: number;
  /** Used only when there is no origin (the typed place couldn't be geocoded). */
  city?: string;
};

/** GET /events with the Filter screen's limits (GST-03 / H3) — merges into the catalog, returns ids in server order. */
export async function filterEventsRemote(f: EventFilterQuery, page = 1): Promise<SearchPage<string>> {
  const distance = !!f.origin && (f.radiusKm != null || f.radiusMinKm != null);
  const r = await eventsApi.list({
    page,
    limit: SEARCH_LIMIT,
    q: f.q?.trim() || undefined,
    date: f.date,
    priceMin: f.priceMin != null ? toCents(f.priceMin) : undefined,
    priceMax: f.priceMax != null ? toCents(f.priceMax) : undefined,
    lat: distance ? f.origin!.lat : undefined,
    lng: distance ? f.origin!.lng : undefined,
    radiusKm: distance ? f.radiusKm : undefined,
    radiusMinKm: distance ? f.radiusMinKm : undefined,
    city: !f.origin && f.city ? f.city : undefined,
    sort: 'soon',
  });
  const mapped = r.data.map(mapEvent);
  useEventsStore.setState((s) => ({ events: mergeEvents(s.events, mapped) }));
  return { items: mapped.map((e) => e.id), hasMore: hasMore(r.pagination) };
}

/** GET /discovery/search/organizations — merges results into the catalog and returns their ids in server order. */
export async function searchOrganizationsRemote(q: string, page = 1): Promise<SearchPage<string>> {
  const r = await discoveryApi.searchOrganizations({ q: q.trim(), page, limit: SEARCH_LIMIT });
  const mapped = r.data.map(mapOrganization);
  useEventsStore.setState((s) => ({ organizations: mergeById(s.organizations, mapped) }));
  return { items: mapped.map((o) => o.id), hasMore: hasMore(r.pagination) };
}

/** GET /discovery/search/users — users carry `mutualFriends` (H2). Queries under 2 characters resolve empty without a request. */
export async function searchUsersPage(q: string, page = 1): Promise<SearchPage<User>> {
  const term = q.trim();
  if (term.length < 2) return { items: [], hasMore: false };
  const r = await discoveryApi.searchUsers({ q: term, page, limit: SEARCH_LIMIT });
  return { items: r.data.map(mapUser), hasMore: hasMore(r.pagination) };
}

/** First page of user search results (organizer pickers). */
export async function searchUsersRemote(q: string, page = 1) {
  return (await searchUsersPage(q, page)).items;
}

/** GET /discovery/tonight — sends lat+lng together (100 km) or neither; merges results into the catalog. */
export async function hydrateTonight(coords?: { lat: number; lng: number } | null) {
  const r = await discoveryApi.tonight({ lat: coords?.lat, lng: coords?.lng, limit: 50 });
  const mapped = r.data.map(mapEvent);
  useEventsStore.setState((s) => ({ events: mergeEvents(s.events, mapped) }));
  return mapped.map((e) => e.id);
}

/** Ends the server session (best effort) and clears local state. */
export async function signOutRemote() {
  try {
    await authApi.logout();
  } catch {
    // Tokens are already cleared by authApi.logout's finally block.
  }
}

/** Load everything the signed-in user needs. Errors are swallowed per section so one failure doesn't blank the app. */
export async function hydrateAll() {
  if (!API_ENABLED) return;
  connectRealtime();
  await Promise.allSettled([hydrateCatalog(), hydrateMyTickets(), hydrateMyOrganizations(), hydrateFavorites(), registerPushDevice(), ensureContractLabels()]);
}

export async function hydrateCatalog() {
  // Event categories are taxonomy keys — load their labels first so cards show "House", not `house`.
  await loadTaxonomy('event_category').then((l) => setTaxonomyLabels('event_category', l), () => undefined);
  // Settle independently: an organizations failure must not blank the event catalog.
  const [eventsRes, orgsRes] = await Promise.allSettled([eventsApi.list({ limit: 50 }), organizationsApi.list({ limit: 50 })]);
  if (eventsRes.status === 'rejected') throw eventsRes.reason;
  const events = eventsRes.value;
  const mapped = events.data.map(mapEvent);
  const orgMap = new Map((orgsRes.status === 'fulfilled' ? orgsRes.value.data : []).map((o) => [o.id, mapOrganization(o)]));
  // Events embed a partial organization — keep any we didn't get from the list.
  for (const e of events.data) {
    if (e.organization?.id && !orgMap.has(e.organization.id) && e.organization.name) {
      orgMap.set(e.organization.id, mapOrganization({ categories: [], verified: false, verificationStatus: 'none', createdAt: '', ownerId: '', status: 'active', type: '', slug: '', ...e.organization } as never));
    }
  }
  useEventsStore.setState((s) => ({
    events: mergeEvents(s.events, mapped),
    organizations: mergeById(s.organizations, [...orgMap.values()]),
  }));
}

export async function hydrateFavorites() {
  const favs = await usersApi.favorites({ limit: 100 });
  useEventsStore.setState((s) => ({ favorites: favs.data.map((e) => e.id), events: mergeEvents(s.events, favs.data.map(mapEvent)) }));
}

/** Organizations the signed-in user belongs to, with their role (owner first). Kept in the auth store (persisted). */
const myOrgs = () => useAuthStore.getState().orgMemberships as { id: string; role: OrgRole | null }[];
/** Ids of every organization the signed-in user belongs to (any role), from GET /organizations/me. */
export function myOrganizationIds() {
  return myOrgs().map((o) => o.id);
}

/** Roles that run an organization from Organizer View (Door Managers work in Door Manager mode instead, O5). */
const MANAGES = (role: OrgRole | null) => role === 'owner' || role === 'event_manager';

/**
 * The organization the host screens act on: the one picked in the side menu's organization switcher, else one I
 * own, else one I manage. Door-Manager-only orgs never (O5).
 */
export function primaryOrganization() {
  const orgs = myOrgs();
  const activeId = useAuthStore.getState().activeOrganizationId;
  return (
    orgs.find((o) => o.id === activeId && MANAGES(o.role)) ?? orgs.find((o) => o.role === 'owner') ?? orgs.find((o) => o.role === 'event_manager')
  );
}

/**
 * Sign-in as an organizer: wait (briefly) for GET /organizations/me so the app opens the dashboard of a returning
 * organizer instead of asking them to create an organization they already have.
 */
async function awaitOrganizerOrganizations() {
  if (useAuthStore.getState().role !== 'organizer') return;
  await Promise.race([hydrateMyOrganizations().catch(() => undefined), new Promise((r) => setTimeout(r, 5000))]);
}

export async function hydrateMyOrganizations() {
  const mine = await organizationsApi.mine();
  const memberships = mine.map((o) => ({ id: o.id, role: (o.myMembership?.role ?? o.myRole ?? null) as OrgRole | null }));
  useAuthStore.setState((s) => ({
    orgMemberships: memberships,
    // Keep the switcher's pick while it is still one of mine; otherwise fall back to the default organization.
    activeOrganizationId: memberships.some((m) => m.id === s.activeOrganizationId && MANAGES(m.role)) ? s.activeOrganizationId : null,
  }));
  if (!mine.length) return;
  useEventsStore.setState((s) => ({ organizations: mergeById(s.organizations, mine.map(mapOrganization)) }));
  useAuthStore.setState({ organizationDone: true });
  const managed = await Promise.all(mine.map((o) => eventsApi.ofOrganization(o.id, { limit: 100 }).catch(() => null)));
  const events = managed.flatMap((p) => p?.data ?? []).map(mapEvent);
  if (events.length) useEventsStore.setState((s) => ({ events: mergeEvents(s.events, events) }));
}

export async function hydrateMyTickets() {
  const [tickets, orders] = await Promise.all([ticketsApi.mine({ scope: 'all' }), ordersApi.mine({ scope: 'all', limit: 100 })]);
  // Cancelled / voided tickets (e.g. a cancelled RSVP, E11) no longer count as "my ticket" for the event.
  const live = tickets.data.filter((t) => t.status !== 'cancelled' && t.status !== 'void');
  const byOrder = new Map<string, string[]>();
  for (const t of live) byOrder.set(t.orderId, [...(byOrder.get(t.orderId) ?? []), t.id]);
  // Confirmed RSVPs on the server → the local RSVP map that drives "Cancel RSVP" on the event page.
  const rsvps = Object.fromEntries(
    orders.data
      .filter((o) => o.source === 'rsvp' && o.status === 'paid')
      .map((o) => [o.eventId, { email: o.buyer?.email ?? '', phone: '', marketingOptIn: false, at: o.createdAt }]),
  );
  useTicketsStore.setState({
    myTickets: live.map(mapTicket),
    orders: orders.data.map((o) => mapOrder(o, byOrder.get(o.id))),
    rsvps,
  });
}

/** 6-hour access tokens from POST /events/:id/unlock (password-protected events), kept for this app session. */
const eventAccess = new Map<string, { token: string; expiresAt: number }>();
export function eventAccessToken(eventId: string) {
  const a = eventAccess.get(eventId);
  return a && a.expiresAt > Date.now() ? a.token : undefined;
}

/** Unlock a password event server-side. Resolves to an error message, or undefined on success. */
export async function unlockEventRemote(eventId: string, password: string): Promise<string | undefined> {
  try {
    const r = await eventsApi.unlock(eventId, password);
    eventAccess.set(eventId, { token: r.accessToken, expiresAt: new Date(r.expiresAt).getTime() });
    useTicketsStore.getState().unlockEvent(eventId);
    await refreshEvent(eventId).catch(() => undefined);
    return undefined;
  } catch (e) {
    return isApiError(e) && (e.status === 401 || e.status === 403 || e.status === 422) ? 'Incorrect password' : errorMessage(e, 'Could not unlock this event');
  }
}

/**
 * R6: access codes that reveal hidden ticket types (`X-Ticket-Access-Code`), kept per event for this app session.
 * Sent on GET /events/:id, the quote, the order and the RSVP.
 */
const ticketAccessCodes = new Map<string, string>();
export function ticketAccessCode(eventId: string) {
  return ticketAccessCodes.get(eventId);
}
/**
 * Promoter links `{origin}/e/{slug}?ref={code}` (and the old `/r/{slug}/{ref}`): POST /tracking/clicks records the
 * click and returns the event id and the attributable `ref` (null when the link is inactive). The ref is kept for
 * this app session and sent as `trackingRef` with the order or RSVP, so the promoter gets the sale.
 */
const trackingRefs = new Map<string, string>();
export function trackingRefFor(eventId: string) {
  return trackingRefs.get(eventId);
}
export async function openPromoterLink(slug: string, ref?: string): Promise<string> {
  const r = await marketingApi.recordClick(slug, ref || undefined);
  // Unknown or unpublished slug: the server answers 200 with `eventId: null`.
  if (!r.eventId) throw new ApiError({ code: 'EVENT_NOT_FOUND', message: 'This event link is not available', status: 404 });
  if (r.ref) trackingRefs.set(r.eventId, r.ref);
  return r.eventId;
}

/** Access headers for an event's purchase calls: the password unlock token and the ticket access code. */
export function eventAccessFor(eventId: string) {
  return { token: eventAccessToken(eventId), accessCode: ticketAccessCodes.get(eventId) };
}

type EventDtoOf = Awaited<ReturnType<typeof eventsApi.get>>;
/** Ticket types the server returned only because of the access code (hidden / code-protected). */
const codeRevealed = (e: EventDtoOf) => (e.ticketTypes ?? []).filter((t) => t.hidden || t.requiresAccessCode).map((t) => t.id);

/** With an access code, the server only returns hidden types the code unlocks: show them to the guest. */
function mapEventWithCode(e: EventDtoOf, code: string | undefined) {
  const event = mapEvent(e);
  if (!code) return event;
  const revealed = new Set(codeRevealed(e));
  return { ...event, ticketTypes: event.ticketTypes.map((t) => (revealed.has(t.id) ? { ...t, options: { ...t.options, hidden: false } } : t)) };
}

/**
 * Try an access code on an event: refetches it with the code and, when that reveals ticket types, keeps the code
 * for the session. Resolves to the number of revealed types (0 = wrong code; nothing is kept).
 */
export async function applyTicketAccessCode(eventId: string, code: string) {
  const trimmed = code.trim();
  const token = eventAccessToken(eventId);
  const e = await eventsApi.get(eventId, { token, accessCode: trimmed });
  const revealed = codeRevealed(e).length;
  if (!revealed) return 0;
  ticketAccessCodes.set(eventId, trimmed);
  useEventsStore.getState().upsertEvent(mapEventWithCode(e, trimmed));
  return revealed;
}

/** Forget an event's access code and reload it (its hidden types disappear again). */
export async function clearTicketAccessCode(eventId: string) {
  ticketAccessCodes.delete(eventId);
  await refreshEvent(eventId);
}

/** Fetch one event (full detail incl. ticket types) and cache it. */
export async function refreshEvent(id: string) {
  const { token, accessCode } = eventAccessFor(id);
  const e = await eventsApi.get(id, token || accessCode ? { token, accessCode } : undefined);
  useEventsStore.getState().upsertEvent(mapEventWithCode(e, accessCode));
  return e;
}

let booted = false;
/**
 * Call once at app start: restores tokens, re-validates the session and keeps the auth store in sync
 * when the session is revoked server-side (refresh-token reuse, account deleted, logout elsewhere).
 */
export async function bootstrapSession() {
  if (!API_ENABLED || booted) return;
  booted = true;
  // Wait for the persisted stores so a stale mock session isn't read before AsyncStorage loads.
  await Promise.all(
    [useAuthStore, useEventsStore, useTicketsStore].map((store) =>
      store.persist.hasHydrated() ? undefined : new Promise<void>((resolve) => store.persist.onFinishHydration(() => resolve())),
    ),
  );
  onTokensChange((t) => {
    if (!t) useAuthStore.getState().signOut();
  });
  const tokens = await loadTokens();
  if (!tokens) {
    // Mock session from an older build — don't pretend the user is signed in against a real server.
    if (useAuthStore.getState().isAuthenticated) useAuthStore.getState().signOut();
    if (!useAuthStore.getState().locationLabel) void deviceLocationFallback();
    void hydrateCatalog().catch(() => undefined);
    return;
  }
  await restoreSession();
}

/**
 * GET /auth/me + hydrate. A suspended / deleted account (403) or a session the API refused to refresh ends the
 * session; a slow server or a lost connection keeps the user signed in on the saved profile and tries again
 * (the old code signed users out whenever the first call of the day failed).
 */
async function restoreSession(attempt = 0): Promise<void> {
  try {
    applyMe(await authApi.me(), { mode: 'refresh' });
    await hydrateAll();
  } catch (e) {
    if (isApiError(e) && e.status === 403) {
      await saveTokens(null);
      return;
    }
    // 401: the client already tried a refresh; it clears the tokens itself when the session is really over.
    if (!currentTokens()) return;
    if (attempt === 0) void hydrateCatalog().catch(() => undefined);
    if (attempt < 4) setTimeout(() => void restoreSession(attempt + 1), 3000 * 2 ** attempt);
  }
}

/** Reload the signed-in profile (GET /auth/me) — Profile tab focus, pull to refresh. */
export async function refreshMe() {
  if (!API_ENABLED || !currentTokens()) return;
  applyMe(await authApi.me(), { mode: 'refresh' });
}

/** Server ids are 24-char hex; anything else is bundled mock data and is dropped once real data arrives. */
const isServerId = (id: string) => /^[a-f0-9]{24}$/i.test(id);

function mergeById<T extends { id: string }>(current: T[], incoming: T[]) {
  const map = new Map(current.filter((x) => isServerId(x.id)).map((x) => [x.id, x]));
  for (const x of incoming) map.set(x.id, x);
  return [...map.values()];
}

type EventLike = { id: string; ticketTypes?: unknown[] };
/**
 * Like mergeById, but list endpoints (catalog, search, favorites) return events without their ticket types: keep the
 * ones a full GET /events/:id already loaded instead of wiping them, which made ticket prices vanish from the event
 * page and the cart until it was reopened.
 */
function mergeEvents<T extends EventLike>(current: T[], incoming: T[]) {
  const known = new Map(current.map((x) => [x.id, x]));
  return mergeById(
    current,
    incoming.map((x) => {
      const prev = known.get(x.id);
      return !x.ticketTypes?.length && prev?.ticketTypes?.length ? { ...x, ticketTypes: prev.ticketTypes } : x;
    }),
  );
}

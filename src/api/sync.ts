/**
 * Bridges the REST API into the existing zustand stores. Screens call these only when `API_ENABLED`;
 * without `EXPO_PUBLIC_API_URL` the app keeps running on the bundled mock data.
 */
import { useAuthStore } from '@/store/auth.store';
import { useEventsStore } from '@/store/events.store';
import { useTicketsStore } from '@/store/tickets.store';

import { API_ENABLED } from './config';
import { errorMessage, isApiError } from './errors';
import { mapEvent, mapOrder, mapOrganization, mapTicket, mapUser, setSelfId, setTaxonomyLabels } from './mappers';
import { authApi } from './services/auth';
import { eventsApi } from './services/events';
import { ordersApi, ticketsApi } from './services/orders';
import { organizationsApi } from './services/organizations';
import { registerPushDevice } from './push';
import { connectRealtime } from './realtime';
import { discoveryApi, metaApi, taxonomyApi } from './services/platform';
import { usersApi } from './services/users';
import { loadTokens, onTokensChange, saveTokens } from './session';
import type { AuthResultDto, ContractDto, MeDto, OrgRole, TaxonomyEntryDto, TaxonomyKind } from './types';

/** Copy the signed-in account into the auth store. */
let selfHasPassword = true;
/** False for Google / Apple-only accounts — they delete their account without a password (A6). */
export const accountHasPassword = () => selfHasPassword;

function applyMe(me: MeDto) {
  setSelfId(me.id);
  if (me.hasPassword != null) selfHasPassword = me.hasPassword;
  const user = mapUser(me);
  useAuthStore.setState((s) => ({
    isAuthenticated: true,
    browseMode: false,
    role: user.role,
    user: { ...s.user, ...user },
    interestsDone: (me.interests?.length ?? 0) > 0 || s.interestsDone,
    profileDone: true,
  }));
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
  applyMe(r.user);
  void hydrateAll();
  if (r.isNew) {
    useAuthStore.setState({ isAuthenticated: false, interestsDone: false, profileDone: false });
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
  applyMe(r.user);
  useAuthStore.setState({ isAuthenticated: false, interestsDone: false, profileDone: false, pendingEmail: email });
  startFlow(r, '/(auth)/choose-interests', { email, phone: input.phone });
  return r;
}

/** Apply a fresh profile returned by a verify endpoint (e.g. phone `link` → `phoneVerified: true`). */
export function applyProfile(me: MeDto) {
  const wasAuthed = useAuthStore.getState().isAuthenticated;
  applyMe(me);
  if (!wasAuthed) useAuthStore.setState({ isAuthenticated: false });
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

// ---------- Server search (organizations / users / tonight) ----------
/** GET /organizations?q=&page=&limit= — merges results into the catalog and returns their ids in server order. */
export async function searchOrganizationsRemote(q: string, page = 1) {
  const r = await organizationsApi.list({ q: q.trim() || undefined, page, limit: 20 });
  const mapped = r.data.map(mapOrganization);
  useEventsStore.setState((s) => ({ organizations: mergeById(s.organizations, mapped) }));
  return mapped.map((o) => o.id);
}

/** GET /users/search — needs 2+ characters, so shorter queries resolve to an empty list without a request. */
export async function searchUsersRemote(q: string, page = 1) {
  const term = q.trim();
  if (term.length < 2) return [];
  const r = await usersApi.search(term, page, 20);
  return r.data.map(mapUser);
}

/** GET /discovery/tonight — sends lat+lng together (100 km) or neither; merges results into the catalog. */
export async function hydrateTonight(coords?: { lat: number; lng: number } | null) {
  const r = await discoveryApi.tonight({ lat: coords?.lat, lng: coords?.lng, limit: 50 });
  const mapped = r.data.map(mapEvent);
  useEventsStore.setState((s) => ({ events: mergeById(s.events, mapped) }));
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
    events: mergeById(s.events, mapped),
    organizations: mergeById(s.organizations, [...orgMap.values()]),
  }));
}

export async function hydrateFavorites() {
  const favs = await usersApi.favorites({ limit: 100 });
  useEventsStore.setState((s) => ({ favorites: favs.data.map((e) => e.id), events: mergeById(s.events, favs.data.map(mapEvent)) }));
}

/** Organizations the signed-in user belongs to, with their role (owner first). */
let myOrgs: { id: string; role: OrgRole | null }[] = [];
/** Ids of every organization the signed-in user belongs to (any role), from GET /organizations/me. */
export function myOrganizationIds() {
  return myOrgs.map((o) => o.id);
}

export function primaryOrganization() {
  return myOrgs.find((o) => o.role === 'owner') ?? myOrgs[0];
}

export async function hydrateMyOrganizations() {
  const mine = await organizationsApi.mine();
  myOrgs = mine.map((o) => ({ id: o.id, role: o.myRole ?? null }));
  if (!mine.length) return;
  useEventsStore.setState((s) => ({ organizations: mergeById(s.organizations, mine.map(mapOrganization)) }));
  useAuthStore.setState({ organizationDone: true });
  const managed = await Promise.all(mine.map((o) => eventsApi.ofOrganization(o.id, { limit: 100 }).catch(() => null)));
  const events = managed.flatMap((p) => p?.data ?? []).map(mapEvent);
  if (events.length) useEventsStore.setState((s) => ({ events: mergeById(s.events, events) }));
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

/** Fetch one event (full detail incl. ticket types) and cache it. */
export async function refreshEvent(id: string) {
  const token = eventAccessToken(id);
  const e = await eventsApi.get(id, token ? { token } : undefined);
  useEventsStore.getState().upsertEvent(mapEvent(e));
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
    void hydrateCatalog().catch(() => undefined);
    return;
  }
  try {
    applyMe(await authApi.me());
    await hydrateAll();
  } catch (e) {
    if (isApiError(e) && (e.status === 401 || e.status === 403)) await saveTokens(null);
    else void hydrateCatalog().catch(() => undefined);
  }
}

/** Server ids are 24-char hex; anything else is bundled mock data and is dropped once real data arrives. */
const isServerId = (id: string) => /^[a-f0-9]{24}$/i.test(id);

function mergeById<T extends { id: string }>(current: T[], incoming: T[]) {
  const map = new Map(current.filter((x) => isServerId(x.id)).map((x) => [x.id, x]));
  for (const x of incoming) map.set(x.id, x);
  return [...map.values()];
}

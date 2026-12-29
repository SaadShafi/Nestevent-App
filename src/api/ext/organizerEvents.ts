/**
 * Organizer event writes (Create / Edit Event wizard, ticketing + checkout setup, publish / cancel / delete).
 *
 * Screens keep editing the local models (wizard draft in the organizer store, live events in the events store);
 * this module pushes those edits to the API. It keeps a per-event **snapshot** of what the server holds and
 * diffs the local state against it, so any sequence of local edits (seeded defaults, duplicates, reorders,
 * group moves…) becomes the minimal set of POST / PATCH / DELETE calls. Server ids replace local ids in place.
 *
 * Every export is a no-op path in mock mode — callers gate on `API_ENABLED`.
 */
import { api } from '@/api/client';
import { API_ENABLED } from '@/api/config';
import { ApiError, errorMessage, isApiError } from '@/api/errors';
import { mapEvent, setTaxonomyLabels, taxonomyLabel, toCents, toDollars } from '@/api/mappers';
import { eventsApi } from '@/api/services/events';
import { mediaApi } from '@/api/services/platform';
import { hydrateMyOrganizations, loadTaxonomy, primaryOrganization } from '@/api/sync';
import type {
  CheckoutQuestionDto,
  CustomFeeDto,
  EventDto,
  EventInput,
  MediaPurpose,
  OrderDto,
  TicketGroupDto,
  TicketRuleDto,
  TicketTypeDto,
  TicketTypeInput,
  ValidityRuleDto,
} from '@/api/types';
import type { CheckoutQuestion, CheckoutSettings, CustomFee, EventItem, TicketGroup, TicketLink, TicketType, TicketValidity } from '@/data/types';
import { ticketValidity } from '@/lib/ticketing';
import { useEventsStore } from '@/store/events.store';
import { emptyCheckout, useOrganizerStore, type EventDraft } from '@/store/organizer.store';

import { combineDateTime } from '@/features/organizer/shared/utils';

// ───────────────────────────── helpers ─────────────────────────────

export const isServerId = (id: string | null | undefined): id is string => !!id && /^[0-9a-f]{24}$/i.test(id);

/** Draft / event lives on the server and API mode is on. */
export const isRemote = (id: string | null | undefined): id is string => API_ENABLED && isServerId(id);

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** Drop undefined / empty-string keys, normalise dates — so DTO-derived and app-derived inputs compare equal. */
function norm(v: unknown): Json {
  if (v === undefined || v === null || v === '') return null;
  if (Array.isArray(v)) return v.map(norm);
  if (typeof v === 'object') {
    const out: Record<string, Json> = {};
    Object.keys(v as object)
      .sort()
      .forEach((k) => {
        const n = norm((v as Record<string, unknown>)[k]);
        if (n !== null) out[k] = n;
      });
    return out;
  }
  return v as Json;
}
const same = (a: unknown, b: unknown) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));
const iso = (d?: string | null) => (d ? new Date(d).toISOString() : undefined);

/** Keys of `next` whose value differs from `prev` (undefined → null so the server clears it). */
function changed<T extends Record<string, unknown>>(next: T, prev: Record<string, unknown> | undefined): Partial<T> {
  const out: Record<string, unknown> = {};
  Object.keys(next).forEach((k) => {
    if (!same(next[k], prev?.[k])) out[k] = next[k] === undefined || next[k] === '' ? null : next[k];
  });
  return out as Partial<T>;
}
const stripEmpty = <T extends Record<string, unknown>>(o: T): T => {
  const out: Record<string, unknown> = {};
  Object.keys(o).forEach((k) => {
    if (o[k] !== undefined && o[k] !== null && o[k] !== '') out[k] = o[k];
  });
  return out as T;
};

/** Readable message for wizard / publish failures (422 EVENT_INCOMPLETE lists what is missing). */
export function publishErrorMessage(e: unknown) {
  if (isApiError(e)) {
    const d = e.details as { missing?: unknown } | undefined;
    if (e.code === 'EVENT_INCOMPLETE' && Array.isArray(d?.missing) && d.missing.length) {
      return `Finish these before publishing: ${d.missing.map((m) => String(m).replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').toLowerCase()).join(', ')}`;
    }
    if (e.code === 'FEES_EXCEED_PRICE') return e.message || 'Fees are higher than a ticket price. Lower the custom fees or raise the price.';
    if (e.code === 'VERSION_CONFLICT') return 'This event was changed somewhere else. We reloaded the latest version — please try again.';
    if (e.code === 'AI_NOT_CONFIGURED' || e.status === 503) return 'The AI assistant isn’t available right now. Upload a flyer instead.';
  }
  return errorMessage(e);
}

// ───────────────────────────── enum maps ─────────────────────────────

const ELIGIBILITY: Record<string, string> = {
  'Complete Public Profile + Profile Picture': 'complete_public_profile',
  'Public Profile only': 'public_profile',
  Anyone: 'anyone',
};
const CAPTURE: Record<string, string> = { 'Email + Phone': 'email_and_phone', 'Email only': 'email_only', 'Phone only': 'phone_only' };
const CONSENT: Record<string, string> = { 'Explicit Opt-In Required': 'explicit_opt_in', Implicit: 'implied', None: 'none' };
const toKey = (map: Record<string, string>, v: string) => map[v] ?? (Object.values(map).includes(v) ? v : undefined);
const toLabel = (map: Record<string, string>, v: string | undefined, fallback: string) =>
  Object.keys(map).find((k) => map[k] === v) ?? (v && map[v] ? v : fallback);

const AREAS = ['general', 'vip', 'backstage', 'custom'];
const AREA_LABEL: Record<string, string> = { general: 'General', vip: 'VIP', backstage: 'Backstage', custom: 'Custom' };
const Q_TYPE = { text: 'text', single: 'single_select', multi: 'multi_select', file: 'file_upload' } as const;
const Q_KIND = { text: 'text', single_select: 'single', multi_select: 'multi', file_upload: 'file' } as const;
const V_TYPE = { datetime: 'date_time', date: 'date_only', duration: 'duration' } as const;
const V_MODE = { date_time: 'datetime', date_only: 'date', duration: 'duration' } as const;

// ───────────────────────────── snapshot ─────────────────────────────

type TypeSnap = { input: TicketTypeInput; allIn: number; requiresCode: boolean; code?: string };
type RuleSnap = { id: string; dependsOn: string; condition: TicketRuleDto['condition']; active: boolean };
type Snapshot = {
  version?: number;
  status: EventDto['status'];
  event: EventInput;
  password?: string;
  feePayer?: 'buyer' | 'organizer';
  types: Map<string, TypeSnap>;
  groups: Map<string, Omit<TicketGroupDto, 'id'>>;
  rules: Map<string, RuleSnap>;
  fees: Map<string, Omit<CustomFeeDto, 'id'>>;
  questions: Map<string, Omit<CheckoutQuestionDto, 'id' | 'version'>>;
  validity: { enabled: boolean; rules: ValidityRuleDto[] };
  confirmation: string;
  terms: string;
};

const snapshots = new Map<string, Snapshot>();
/** Latest host DTO per event (fee preview, status). */
const lastDto = new Map<string, EventDto>();

function eventInputFromDto(e: EventDto): EventInput {
  return {
    title: e.title,
    description: e.description,
    category: e.category,
    cover: e.cover ?? undefined,
    flyer: e.flyer ?? undefined,
    gallery: e.gallery ?? [],
    startAt: iso(e.startAt),
    endAt: iso(e.endAt),
    timezone: e.timezone,
    venueName: e.venueName,
    location: e.location,
    visibility: e.visibility,
    attendance: e.attendance,
    showAttendeesPublic: e.showAttendeesPublic,
    guestList: e.guestList,
  };
}

function typeInputFromDto(t: TicketTypeDto, index: number): TicketTypeInput {
  return {
    name: t.name,
    price: t.price,
    quantity: t.quantity,
    minPerOrder: t.minPerOrder,
    maxPerOrder: t.maxPerOrder,
    salesStartAt: iso(t.salesStartAt),
    salesEndAt: iso(t.salesEndAt),
    ageRestriction: t.ageRestriction ?? 'none',
    description: t.description,
    accessArea: t.accessArea,
    checkoutNote: t.checkoutNote,
    isGuestList: !!t.isGuestList,
    enabled: t.enabled,
    hidden: !!t.hidden,
    transferable: t.transferable !== false,
    sortOrder: index,
  } as TicketTypeInput;
}

const groupInputFromDto = (g: TicketGroupDto, i: number): Omit<TicketGroupDto, 'id'> => ({
  name: g.name,
  description: g.description,
  visibility: g.visibility,
  ticketTypeIds: g.ticketTypeIds,
  sortOrder: i,
});
const feeInputFromDto = (f: CustomFeeDto): Omit<CustomFeeDto, 'id'> => ({
  name: f.name,
  type: f.type,
  amount: f.amount,
  scope: f.scope ?? (f.ticketTypeIds?.length ? 'ticket_types' : 'entire_event'),
  ticketTypeIds: f.scope === 'ticket_types' ? (f.ticketTypeIds ?? []) : undefined,
  active: f.active,
});
const questionInputFromDto = (q: CheckoutQuestionDto, i: number) => ({
  question: q.question,
  type: q.type,
  options: q.type === 'single_select' || q.type === 'multi_select' ? (q.options ?? []) : undefined,
  required: !!q.required,
  sortOrder: i,
});
const validityFromDto = (v: EventDto['ticketValidity']) => ({
  enabled: !!v?.enabled,
  rules: (v?.rules ?? []).map((r) => ({
    ticketTypeId: r.ticketTypeId,
    type: r.type,
    startAt: iso(r.startAt),
    endAt: iso(r.endAt),
    durationMinutes: r.durationMinutes,
  })),
});

/** Fill missing sub-resources (some deployments omit them from GET /events/:id). */
async function completeDto(e: EventDto): Promise<EventDto> {
  const [groups, rules, fees, questions, validity] = await Promise.all([
    e.ticketGroups ? e.ticketGroups : eventsApi.ticketGroups(e.id).catch(() => []),
    e.ticketRules ? e.ticketRules : eventsApi.ticketRules(e.id).catch(() => []),
    e.customFees ? e.customFees : eventsApi.customFees(e.id).catch(() => []),
    e.checkoutQuestions ? e.checkoutQuestions : eventsApi.checkoutQuestions(e.id).catch(() => []),
    e.ticketValidity ? e.ticketValidity : eventsApi.validity(e.id).catch(() => ({ enabled: false, rules: [] })),
  ]);
  return { ...e, ticketGroups: groups, ticketRules: rules, customFees: fees, checkoutQuestions: questions, ticketValidity: validity };
}

function snapshotFrom(e: EventDto, prev?: Snapshot): Snapshot {
  const types = new Map<string, TypeSnap>();
  (e.ticketTypes ?? []).forEach((t, i) =>
    types.set(t.id, {
      input: typeInputFromDto(t, i),
      allIn: t.allInPrice ?? t.price,
      requiresCode: !!t.requiresAccessCode,
      code: prev?.types.get(t.id)?.code,
    }),
  );
  return {
    version: e.version,
    status: e.status,
    event: eventInputFromDto(e),
    password: prev?.password,
    feePayer: e.feePayer,
    types,
    groups: new Map((e.ticketGroups ?? []).map((g, i) => [g.id, groupInputFromDto(g, i)])),
    rules: new Map((e.ticketRules ?? []).map((r) => [r.controlledTicketTypeId, { id: r.id, dependsOn: r.dependsOnTicketTypeId, condition: r.condition, active: r.active }])),
    fees: new Map((e.customFees ?? []).map((f) => [f.id, feeInputFromDto(f)])),
    questions: new Map((e.checkoutQuestions ?? []).map((q, i) => [q.id, questionInputFromDto(q, i)])),
    validity: validityFromDto(e.ticketValidity),
    confirmation: e.confirmationMessage ?? '',
    terms: e.terms?.body ?? '',
  };
}

function remember(e: EventDto) {
  lastDto.set(e.id, e);
  const prev = snapshots.get(e.id);
  snapshots.set(e.id, snapshotFrom(e, prev));
}

// ───────────────────────────── DTO → app (host view) ─────────────────────────────

/** Host view of a ticket type: face price (what the organizer typed), plus options the API doesn't store. */
function hostTicketType(t: TicketTypeDto, e: EventDto, local?: TicketType): TicketType {
  const rule = (e.ticketRules ?? []).find((r) => r.controlledTicketTypeId === t.id);
  const v = (e.ticketValidity?.rules ?? []).find((r) => r.ticketTypeId === t.id);
  const lo = local?.options ?? {};
  const link: TicketLink | undefined = rule
    ? {
        ticketTypeId: rule.dependsOnTicketTypeId,
        mode: lo.link?.mode ?? 'cant_buy_until',
        condition: rule.condition === 'cant_buy_until' ? 'sales_end' : 'sells_out',
        active: rule.active,
      }
    : undefined;
  const validity: TicketValidity | undefined = v
    ? { mode: V_MODE[v.type], from: v.startAt, until: v.endAt, durationHours: v.durationMinutes ? Math.round(v.durationMinutes / 60) : undefined }
    : undefined;
  return {
    id: t.id,
    name: t.name,
    price: toDollars(t.price),
    quantity: t.quantity,
    sold: t.sold ?? 0,
    minPerOrder: t.minPerOrder,
    maxPerOrder: t.maxPerOrder,
    ageRestriction: t.ageRestriction && t.ageRestriction !== 'none' ? t.ageRestriction : undefined,
    description: t.description,
    accessArea: t.accessArea ? (AREA_LABEL[t.accessArea] ?? t.accessArea) : undefined,
    checkoutNote: t.checkoutNote,
    startTime: local?.startTime,
    endTime: local?.endTime,
    saleEnds: t.salesEndAt ?? undefined,
    isGuestList: t.isGuestList,
    enabled: t.enabled,
    options: {
      ...lo,
      hidden: t.hidden || undefined,
      disabled: undefined,
      salesStart: t.salesStartAt ?? undefined,
      salesEnd: t.salesEndAt ?? undefined,
      allowTransfers: t.transferable !== false,
      password: t.requiresAccessCode ? lo.password : undefined,
      link,
      validity,
      validUntil: undefined,
    },
  };
}

function hostSetup(e: EventDto, local?: { ticketTypes?: TicketType[]; ticketGroups?: TicketGroup[]; checkout?: CheckoutSettings }) {
  const localTypes = new Map((local?.ticketTypes ?? []).map((t) => [t.id, t]));
  const ticketTypes = (e.ticketTypes ?? []).map((t) => hostTicketType(t, e, localTypes.get(t.id)));
  const ticketGroups: TicketGroup[] = (e.ticketGroups ?? []).map((g) => ({
    id: g.id,
    name: g.name,
    description: g.description,
    visible: g.visibility !== 'hidden',
    ticketTypeIds: g.ticketTypeIds,
  }));
  // Groups not on the server yet (created but still empty) stay local.
  (local?.ticketGroups ?? []).forEach((g) => {
    if (!isServerId(g.id)) ticketGroups.push({ ...g, ticketTypeIds: g.ticketTypeIds.filter((id) => ticketTypes.some((t) => t.id === id)) });
  });
  const checkout: CheckoutSettings = {
    customFees: (e.customFees ?? []).map(
      (f): CustomFee => ({
        id: f.id,
        name: f.name,
        type: f.type,
        amount: f.type === 'fixed' ? toDollars(f.amount) : f.amount,
        // W4: fixed custom fees are charged per eligible paid ticket.
        perTicket: f.type === 'fixed',
        enabled: f.active,
        appliesTo: f.scope === 'ticket_types' ? f.ticketTypeIds : undefined,
      }),
    ),
    questions: (e.checkoutQuestions ?? []).map((q): CheckoutQuestion => ({ id: q.id, kind: Q_KIND[q.type], question: q.question, options: q.options ?? [], required: q.required })),
    confirmationMessage: e.confirmationMessage ?? '',
    termsOfService: e.terms?.body ?? local?.checkout?.termsOfService ?? '',
  };
  return { ticketTypes, ticketGroups, checkout };
}

/** Full host-side EventItem (face prices, rules / validity on the ticket types, guest-list labels). */
export function hostEventItem(e: EventDto, local?: EventItem): EventItem {
  const base = mapEvent(e);
  const setup = hostSetup(e, local);
  return {
    ...base,
    ...setup,
    priceFrom: base.priceFrom,
    validityEnabled: !!e.ticketValidity?.enabled,
    invitedUserIds: local?.invitedUserIds,
    password: local?.password,
    guestList: {
      ...base.guestList,
      eligibility: toLabel(ELIGIBILITY, e.guestList?.eligibility, 'Complete Public Profile + Profile Picture'),
      contactCapture: toLabel(CAPTURE, e.guestList?.contactCapture, 'Email + Phone'),
      marketingConsent: toLabel(CONSENT, e.guestList?.marketingConsent, 'Explicit Opt-In Required'),
    },
  };
}

function storeHostEvent(e: EventDto) {
  const store = useEventsStore.getState();
  store.upsertEvent(hostEventItem(e, store.events.find((x) => x.id === e.id)));
}

// ───────────────────────────── per-event queue ─────────────────────────────

const queues = new Map<string, Promise<unknown>>();
function enqueue<T>(id: string, job: () => Promise<T>): Promise<T> {
  const prev = queues.get(id) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(job);
  queues.set(id, next.catch(() => undefined));
  return next;
}

const inflight = new Map<string, Promise<EventDto>>();
/** GET the event as its host (complete sub-resources), refresh the snapshot. */
export function fetchHostEvent(id: string): Promise<EventDto> {
  let p = inflight.get(id);
  if (!p) {
    p = eventsApi
      .get(id)
      .then(completeDto)
      .then((e) => {
        remember(e);
        return e;
      })
      .finally(() => inflight.delete(id));
    inflight.set(id, p);
  }
  return p;
}

async function ensureSnapshot(id: string) {
  if (!snapshots.has(id)) await fetchHostEvent(id);
  return snapshots.get(id)!;
}

/** Load an event for an organizer screen into the events store (face prices etc.). */
export async function loadHostEvent(id: string) {
  await loadTaxonomy('event_category').then((l) => setTaxonomyLabels('event_category', l), () => undefined);
  const e = await enqueue(id, () => fetchHostEvent(id));
  storeHostEvent(e);
  return e;
}

// ───────────────────────────── local state sources ─────────────────────────────

export type SetupSource = 'draft' | 'event';
type SetupState = { ticketTypes: TicketType[]; ticketGroups: TicketGroup[]; checkout: CheckoutSettings; validityEnabled?: boolean };

function readSetup(id: string, source: SetupSource): SetupState | undefined {
  if (source === 'draft') {
    const d = useOrganizerStore.getState().draft;
    if (d.id !== id) return undefined;
    return { ticketTypes: d.ticketTypes, ticketGroups: d.ticketGroups ?? [], checkout: d.checkout ?? emptyCheckout() };
  }
  const e = useEventsStore.getState().events.find((x) => x.id === id);
  if (!e) return undefined;
  return { ticketTypes: e.ticketTypes, ticketGroups: e.ticketGroups ?? [], checkout: e.checkout ?? emptyCheckout(), validityEnabled: e.validityEnabled };
}

function writeSetup(id: string, source: SetupSource, fn: (s: SetupState) => Partial<SetupState>) {
  const cur = readSetup(id, source);
  if (!cur) return;
  const patch = fn(cur);
  if (source === 'draft') {
    const { validityEnabled: _v, ...p } = patch;
    useOrganizerStore.getState().setDraft(p);
  } else {
    const e = useEventsStore.getState().events.find((x) => x.id === id);
    if (e) useEventsStore.getState().upsertEvent({ ...e, ...patch });
  }
}

/** Replace a local id with its server id everywhere it is referenced. */
function remapId(id: string, source: SetupSource, from: string, to: string) {
  const r = (x: string) => (x === from ? to : x);
  writeSetup(id, source, (s) => ({
    ticketTypes: s.ticketTypes.map((t) => ({
      ...t,
      id: r(t.id),
      options: t.options?.link ? { ...t.options, link: { ...t.options.link, ticketTypeId: r(t.options.link.ticketTypeId) } } : t.options,
    })),
    ticketGroups: s.ticketGroups.map((g) => ({ ...g, id: r(g.id), ticketTypeIds: g.ticketTypeIds.map(r) })),
    checkout: {
      ...s.checkout,
      customFees: s.checkout.customFees.map((f) => ({ ...f, id: r(f.id), appliesTo: f.appliesTo?.map(r) })),
      questions: s.checkout.questions.map((q) => ({ ...q, id: r(q.id) })),
    },
  }));
}

/** Overwrite the local setup with the server's (keeps options the API doesn't store). */
function applyServerSetup(id: string, source: SetupSource, e: EventDto) {
  if (source === 'event') {
    const local = useEventsStore.getState().events.find((x) => x.id === id);
    useEventsStore.getState().upsertEvent(hostEventItem(e, local));
    return;
  }
  const cur = readSetup(id, source);
  if (!cur) return;
  const s = hostSetup(e, cur);
  useOrganizerStore.getState().setDraft({ ...s, checkout: { ...s.checkout, termsOfService: cur.checkout.termsOfService || s.checkout.termsOfService } });
}

/** After a failed write: reload the server truth into the local state. */
export async function reloadSetup(id: string, source: SetupSource) {
  if (!isRemote(id)) return;
  const e = await fetchHostEvent(id);
  applyServerSetup(id, source, e);
}

// ───────────────────────────── app → API inputs ─────────────────────────────

function typeInput(t: TicketType, index: number, snap?: TypeSnap): TicketTypeInput {
  const o = t.options ?? {};
  let price = toCents(t.price);
  // Screens fed by the guest mapper hold the all-in price; never send that back as the face value.
  if (snap && price === snap.allIn && price !== snap.input.price) price = snap.input.price as number;
  const area = (t.accessArea ?? '').toLowerCase();
  return {
    name: t.name,
    price,
    quantity: t.quantity,
    minPerOrder: t.minPerOrder,
    maxPerOrder: t.maxPerOrder,
    salesStartAt: iso(o.salesStart),
    salesEndAt: iso(o.salesEnd ?? t.saleEnds),
    ageRestriction: t.ageRestriction && t.ageRestriction !== 'None' ? t.ageRestriction : 'none',
    description: t.description,
    accessArea: AREAS.includes(area) ? area : area ? 'custom' : undefined,
    checkoutNote: t.checkoutNote,
    isGuestList: !!t.isGuestList,
    enabled: t.enabled && !o.disabled,
    hidden: !!o.hidden,
    transferable: o.allowTransfers !== false,
    sortOrder: index,
  } as TicketTypeInput;
}

function feeInput(f: CustomFee, idOf: (x: string) => string | undefined): Omit<CustomFeeDto, 'id'> {
  const ids = (f.appliesTo ?? []).map(idOf).filter((x): x is string => !!x);
  return {
    name: f.name,
    type: f.type,
    amount: f.type === 'fixed' ? toCents(f.amount) : Math.round(f.amount * 100) / 100,
    scope: f.appliesTo?.length ? 'ticket_types' : 'entire_event',
    ticketTypeIds: f.appliesTo?.length ? ids : undefined,
    active: f.enabled !== false,
  };
}

const questionInput = (q: CheckoutQuestion, i: number) => ({
  question: q.question,
  type: Q_TYPE[q.kind],
  options: q.kind === 'single' || q.kind === 'multi' ? q.options : undefined,
  required: q.required,
  sortOrder: i,
});

function validityInput(types: TicketType[], enabled: boolean) {
  return {
    enabled,
    rules: types
      .filter((t) => isServerId(t.id) && ticketValidity(t))
      .map((t) => {
        const v = ticketValidity(t)!;
        return v.mode === 'duration'
          ? { ticketTypeId: t.id, type: 'duration' as const, durationMinutes: Math.round((v.durationHours ?? 0) * 60) }
          : { ticketTypeId: t.id, type: V_TYPE[v.mode], startAt: iso(v.from), endAt: iso(v.until) };
      }),
  };
}

/** O3: only `sells_out` / `cant_buy_until` exist; the app's "sales end" condition maps to `cant_buy_until`. */
const ruleCondition = (l: TicketLink): TicketRuleDto['condition'] => (l.condition === 'sales_end' ? 'cant_buy_until' : 'sells_out');

// ───────────────────────────── setup sync ─────────────────────────────

/**
 * Push the local ticketing + checkout setup of `id` to the server: ticket types, groups, rules, custom fees,
 * checkout questions, validity, confirmation message, terms and the fee payer. Serialised per event.
 * Throws the first ApiError (e.g. 409 TICKET_TYPE_IN_USE); the caller decides whether to reload.
 */
export function syncSetup(id: string, source: SetupSource): Promise<void> {
  if (!isRemote(id)) return Promise.resolve();
  return enqueue(id, () => runSync(id, source));
}

async function runSync(id: string, source: SetupSource) {
  const snap = await ensureSnapshot(id);
  let s = readSetup(id, source);
  if (!s) return;

  const localIds = new Set(s.ticketTypes.map((t) => t.id));
  const desiredRules = new Map<string, TicketLink>();
  s.ticketTypes.forEach((t) => t.options?.link && desiredRules.set(t.id, t.options.link));

  // 1. Rules that go away (or point at a removed ticket) — before ticket deletes, which a rule would block.
  for (const [controlled, r] of [...snap.rules]) {
    const want = desiredRules.get(controlled);
    if (!want || !localIds.has(controlled) || !localIds.has(want.ticketTypeId)) {
      await eventsApi.removeTicketRule(id, r.id);
      snap.rules.delete(controlled);
    }
  }

  // 2. Groups: delete removed ones; drop members that left (additions come after new tickets exist).
  const localGroups = new Map(s.ticketGroups.map((g) => [g.id, g]));
  for (const [gid, g] of [...snap.groups]) {
    const want = localGroups.get(gid);
    if (!want) {
      await eventsApi.removeTicketGroup(id, gid);
      snap.groups.delete(gid);
      continue;
    }
    const keep = g.ticketTypeIds.filter((x) => want.ticketTypeIds.includes(x) && localIds.has(x));
    if (keep.length !== g.ticketTypeIds.length && keep.length) {
      const dto = await eventsApi.updateTicketGroup(id, gid, { ticketTypeIds: keep });
      snap.groups.set(gid, { ...g, ticketTypeIds: dto.ticketTypeIds ?? keep });
    }
  }

  // 3. Ticket types: delete, create (remap ids), update.
  for (const [ttId] of [...snap.types]) {
    if (!localIds.has(ttId)) {
      await eventsApi.removeTicketType(id, ttId);
      snap.types.delete(ttId);
    }
  }
  for (const [i, t] of s.ticketTypes.entries()) {
    const prev = snap.types.get(t.id);
    const input = typeInput(t, i, prev);
    const code = t.options?.password?.trim() ?? '';
    if (!prev) {
      const dto = await eventsApi.addTicketType(id, stripEmpty({ ...input, ...(code ? { accessCode: code } : null) }) as TicketTypeInput);
      snap.types.set(dto.id, { input: typeInputFromDto(dto, i), allIn: dto.allInPrice ?? dto.price, requiresCode: !!code, code });
      if (dto.id !== t.id) remapId(id, source, t.id, dto.id);
      continue;
    }
    const diff = changed(input as Record<string, unknown>, prev.input as Record<string, unknown>);
    const known = prev.code ?? (prev.requiresCode ? undefined : '');
    const codeChanged = known === undefined ? !!code : code !== known;
    if (Object.keys(diff).length || codeChanged) {
      const body = { ...diff, ...(codeChanged ? { accessCode: code } : null) } as TicketTypeInput;
      const dto = await eventsApi.updateTicketType(id, t.id, body);
      snap.types.set(t.id, { input: { ...input, price: dto.price ?? input.price }, allIn: dto.allInPrice ?? prev.allIn, requiresCode: !!code, code });
    }
  }

  s = readSetup(id, source) ?? s;
  const ttIds = new Set(s.ticketTypes.filter((t) => isServerId(t.id)).map((t) => t.id));

  // 4. Groups: create (once they have tickets) / update.
  for (const [i, g] of s.ticketGroups.entries()) {
    const members = g.ticketTypeIds.filter((x) => ttIds.has(x));
    const input = { name: g.name, description: g.description, visibility: g.visible ? 'visible' : 'hidden', ticketTypeIds: members, sortOrder: i } as Omit<TicketGroupDto, 'id'>;
    const prev = snap.groups.get(g.id);
    if (!prev) {
      if (!members.length) continue;
      const dto = await eventsApi.addTicketGroup(id, stripEmpty(input));
      snap.groups.set(dto.id, input);
      if (dto.id !== g.id) remapId(id, source, g.id, dto.id);
      continue;
    }
    if (!members.length) {
      // The API needs at least one ticket in a group — an emptied group is removed.
      await eventsApi.removeTicketGroup(id, g.id);
      snap.groups.delete(g.id);
      continue;
    }
    const diff = changed(input as Record<string, unknown>, prev as Record<string, unknown>);
    if (Object.keys(diff).length) {
      await eventsApi.updateTicketGroup(id, g.id, diff as Partial<TicketGroupDto>);
      snap.groups.set(g.id, input);
    }
  }

  // 5. Rules: create / update.
  for (const t of s.ticketTypes) {
    const l = t.options?.link;
    if (!l || !ttIds.has(t.id) || !ttIds.has(l.ticketTypeId)) continue;
    const want = { dependsOn: l.ticketTypeId, condition: ruleCondition(l), active: l.active !== false };
    const prev = snap.rules.get(t.id);
    if (!prev) {
      const dto = await eventsApi.addTicketRule(id, { controlledTicketTypeId: t.id, dependsOnTicketTypeId: want.dependsOn, condition: want.condition, active: want.active });
      snap.rules.set(t.id, { id: dto.id, ...want });
    } else if (prev.dependsOn !== want.dependsOn || prev.condition !== want.condition || prev.active !== want.active) {
      const body: Partial<TicketRuleDto> = {};
      if (prev.dependsOn !== want.dependsOn) body.dependsOnTicketTypeId = want.dependsOn;
      if (prev.condition !== want.condition) body.condition = want.condition;
      if (prev.active !== want.active) body.active = want.active;
      await eventsApi.updateTicketRule(id, prev.id, body);
      snap.rules.set(t.id, { id: prev.id, ...want });
    }
  }

  // 6. Custom fees.
  const idOf = (x: string) => (ttIds.has(x) ? x : undefined);
  const localFees = new Set(s.checkout.customFees.map((f) => f.id));
  for (const [fid] of [...snap.fees]) {
    if (!localFees.has(fid)) {
      await eventsApi.removeCustomFee(id, fid);
      snap.fees.delete(fid);
    }
  }
  for (const f of s.checkout.customFees) {
    const input = feeInput(f, idOf);
    if (input.scope === 'ticket_types' && !input.ticketTypeIds?.length) continue;
    const prev = snap.fees.get(f.id);
    if (!prev) {
      const dto = await eventsApi.addCustomFee(id, stripEmpty(input));
      snap.fees.set(dto.id, input);
      if (dto.id !== f.id) remapId(id, source, f.id, dto.id);
    } else {
      const diff = changed(input as Record<string, unknown>, prev as Record<string, unknown>);
      if (Object.keys(diff).length) {
        await eventsApi.updateCustomFee(id, f.id, diff as Partial<CustomFeeDto>);
        snap.fees.set(f.id, input);
      }
    }
  }

  // 7. Checkout questions.
  const localQs = new Set(s.checkout.questions.map((q) => q.id));
  for (const [qid] of [...snap.questions]) {
    if (!localQs.has(qid)) {
      await eventsApi.removeQuestion(id, qid);
      snap.questions.delete(qid);
    }
  }
  for (const [i, q] of s.checkout.questions.entries()) {
    const input = questionInput(q, i);
    const prev = snap.questions.get(q.id);
    if (!prev) {
      const dto = await eventsApi.addQuestion(id, stripEmpty(input) as Omit<CheckoutQuestionDto, 'id'>);
      snap.questions.set(dto.id, input);
      if (dto.id !== q.id) remapId(id, source, q.id, dto.id);
    } else {
      const diff = changed(input as Record<string, unknown>, prev as Record<string, unknown>);
      if (Object.keys(diff).length) {
        await eventsApi.updateQuestion(id, q.id, diff as Partial<CheckoutQuestionDto>);
        snap.questions.set(q.id, input);
      }
    }
  }

  s = readSetup(id, source) ?? s;

  // 8. Validity (live-event screens only — the wizard has no validity step).
  if (source === 'event') {
    const want = validityInput(s.ticketTypes, !!s.validityEnabled);
    if (!same(want, snap.validity)) {
      const res = await eventsApi.setValidity(id, want);
      snap.validity = validityFromDto(res ?? want);
    }
  }

  // 9. Event-level checkout bits: confirmation message, fee payer, terms.
  const eventPatch: EventInput = {};
  const confirmation = s.checkout.confirmationMessage.trim();
  if (confirmation !== snap.confirmation.trim()) eventPatch.confirmationMessage = confirmation;
  const feePayer = feePayers.get(id);
  if (feePayer && feePayer !== (snap.feePayer ?? 'buyer')) eventPatch.feePayer = feePayer;
  if (Object.keys(eventPatch).length) {
    const dto = await eventsApi.update(id, eventPatch);
    snap.confirmation = dto.confirmationMessage ?? confirmation;
    snap.feePayer = dto.feePayer ?? feePayer;
    snap.version = dto.version ?? snap.version;
  }
  const terms = s.checkout.termsOfService.trim();
  if (terms && terms !== snap.terms.trim()) {
    const res = await eventsApi.setTerms(id, terms);
    snap.terms = res?.body ?? terms;
  }
}

// ───────────────────────────── wizard: event fields ─────────────────────────────

/** W2: who pays the service fee is per event; the choice made on Review, per draft / event id. */
const feePayers = new Map<string, 'buyer' | 'organizer'>();
export const draftFeePayer = (id: string) => feePayers.get(id) ?? snapshots.get(id)?.feePayer ?? 'buyer';
export const setDraftFeePayer = (id: string, payer: 'buyer' | 'organizer') => feePayers.set(id, payer);

/** Category picked in the wizard, per draft / event id (the draft model has no category field). */
const categories = new Map<string, string>();
export const draftCategory = (id: string) => categories.get(id) ?? snapshots.get(id)?.event.category ?? useEventsStore.getState().events.find((e) => e.id === id)?.categoryKey;
export const setDraftCategory = (id: string, key: string) => categories.set(id, key);

/** Event categories (taxonomy keys + labels) for the wizard picker. */
export async function eventCategoryOptions() {
  const list = await loadTaxonomy('event_category');
  setTaxonomyLabels('event_category', list);
  return list.map((c) => ({ value: c.key, label: taxonomyLabel('event_category', c.key) }));
}

const uploaded = new Map<string, string>();
const isLocalUri = (u: string) => !/^https?:\/\//i.test(u);
const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', gif: 'image/gif' };

/** presign → PUT → confirm for a picked image; remote URLs pass through. */
export async function uploadImage(uri: string, purpose: MediaPurpose) {
  if (!isLocalUri(uri)) return uri;
  const hit = uploaded.get(`${purpose}:${uri}`);
  if (hit) return hit;
  const blob = await (await fetch(uri)).blob();
  const ext = uri.split('?')[0]!.split('.').pop()?.toLowerCase() ?? '';
  const mimeType = blob.type || MIME[ext] || 'image/jpeg';
  const res = await mediaApi.upload({ uri, mimeType, size: blob.size, name: uri.split('/').pop() }, purpose);
  uploaded.set(`${purpose}:${uri}`, res.publicUrl);
  return res.publicUrl;
}

async function uploadDraftMedia(d: EventDraft) {
  const photos: string[] = [];
  for (const [i, p] of d.photos.entries()) photos.push(await uploadImage(p, i === 0 ? 'event_cover' : 'event_gallery'));
  const flyer = d.flyer ? await uploadImage(d.flyer, 'event_flyer') : null;
  // Swap local URIs for their URLs so the next save doesn't upload again.
  const cur = useOrganizerStore.getState().draft;
  if (cur.id === d.id) {
    useOrganizerStore.getState().setDraft({
      photos: cur.photos.map((p) => photos[d.photos.indexOf(p)] ?? p),
      flyer: cur.flyer === d.flyer ? flyer : cur.flyer,
    });
  }
  return { photos, flyer };
}

function draftEventInput(d: EventDraft, media: { photos: string[]; flyer: string | null }, snap?: Snapshot): EventInput {
  const loc = snap?.event.location;
  const timezone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return undefined;
    }
  })();
  const startAt = d.startDate && d.startTime ? iso(combineDateTime(d.startDate, d.startTime)) : undefined;
  const endAt = (d.endDate ?? d.startDate) && (d.endTime ?? d.startTime) ? iso(combineDateTime(d.endDate ?? d.startDate!, d.endTime ?? d.startTime!)) : undefined;
  return {
    title: d.name.trim(),
    description: d.description.trim(),
    category: draftCategory(d.id),
    // Same rule as the wizard preview (buildEvent / draftToEvent) and the web app: the flyer is the cover,
    // the first photo only when there is no flyer. Sending photos[0] first made a new flyer never show.
    cover: media.flyer ?? media.photos[0] ?? undefined,
    flyer: media.flyer ?? undefined,
    gallery: media.photos,
    startAt,
    endAt,
    timezone: snap?.event.timezone ?? timezone,
    venueName: d.venueName.trim(),
    location: {
      address: d.location.trim() || undefined,
      city: d.city.trim() || undefined,
      state: d.state?.trim() || undefined,
      country: d.country.trim() || undefined,
      zipcode: d.zipcode.trim() || undefined,
      lat: d.coords?.latitude ?? loc?.lat,
      lng: d.coords?.longitude ?? loc?.lng,
    },
    visibility: d.visibility === 'invite' ? 'invite_only' : d.visibility,
    attendance: d.attendance,
    showAttendeesPublic: d.showAttendeesPublic,
    guestList: {
      enabled: d.guestList.enabled,
      capacity: Number(d.guestList.capacity) || 0,
      eligibility: (toKey(ELIGIBILITY, d.guestList.eligibility) ?? 'complete_public_profile') as never,
      contactCapture: toKey(CAPTURE, d.guestList.contactCapture),
      marketingConsent: toKey(CONSENT, d.guestList.marketingConsent),
    },
  };
}

async function organizationIdFor(d: EventDraft) {
  if (isServerId(d.organizationId)) return d.organizationId;
  if (!primaryOrganization()) await hydrateMyOrganizations().catch(() => undefined);
  const org = primaryOrganization();
  if (!org) throw new ApiError({ code: 'NO_ORGANIZATION', message: 'Create an organization before creating events.', status: 400 });
  return org.id;
}

/**
 * Save the wizard draft: POST /events the first time (the draft takes the server id), PATCH the changed
 * fields after that, then push the ticketing / checkout setup. Returns the server event.
 */
export async function saveDraftRemote(opts: { setup?: boolean } = {}): Promise<EventDto | undefined> {
  if (!API_ENABLED) return undefined;
  const d0 = useOrganizerStore.getState().draft;
  const media = await uploadDraftMedia(d0);
  const d = useOrganizerStore.getState().draft;

  let id = d.id;
  if (!isServerId(id)) {
    const organizationId = await organizationIdFor(d);
    const input = draftEventInput(d, media);
    const body = stripEmpty({ ...input, organizationId, ...(d.visibility === 'password' && d.password ? { password: d.password } : null) }) as EventInput & { organizationId: string };
    const created = await eventsApi.create(body);
    const full = await completeDto(created);
    remember(full);
    const snap = snapshots.get(created.id)!;
    if (d.visibility === 'password') snap.password = d.password;
    const cat = categories.get(d.id);
    if (cat) categories.set(created.id, cat);
    id = created.id;
    const latest = useOrganizerStore.getState().draft;
    if (latest.id === d.id) useOrganizerStore.getState().setDraft({ id, organizationId });
    useEventsStore.getState().upsertEvent(hostEventItem(full));
  } else {
    await enqueue(id, async () => {
      const snap = await ensureSnapshot(id);
      const input = draftEventInput(d, media, snap);
      const diff = changed(input as Record<string, unknown>, snap.event as Record<string, unknown>) as EventInput;
      if (diff.location) diff.location = stripEmpty(input.location ?? {});
      if (d.visibility === 'password' && d.password && d.password !== snap.password) diff.password = d.password;
      if (!Object.keys(diff).length) return;
      try {
        const dto = await eventsApi.update(id, { ...diff, version: snap.version });
        snap.event = eventInputFromDto(dto);
        snap.version = dto.version ?? snap.version;
        if (diff.password) snap.password = diff.password;
        lastDto.set(id, { ...(lastDto.get(id) ?? dto), ...dto });
      } catch (e) {
        if (isApiError(e) && e.code === 'VERSION_CONFLICT') await fetchHostEvent(id).catch(() => undefined);
        throw e;
      }
    });
  }

  if (opts.setup !== false) await syncSetup(id, 'draft');
  await syncInvites(id).catch(() => undefined);
  return lastDto.get(id);
}

// ───────────────────────────── invites ─────────────────────────────

/** Server invites of an event: userId → invite id. */
export async function eventInvites(id: string) {
  const r = await eventsApi.invites(id, { limit: 100 });
  return r.data;
}

/** Invite-only / private draft: invite the picked users, revoke the ones taken off. */
export async function syncInvites(id: string) {
  if (!isRemote(id)) return;
  const d = useOrganizerStore.getState().draft;
  if (d.id !== id || (d.visibility !== 'invite' && d.visibility !== 'private')) return;
  const want = new Set(d.invitedUserIds.filter(isServerId));
  const have = await eventInvites(id);
  const haveUsers = new Set(have.map((i) => i.userId).filter(Boolean));
  const add = [...want].filter((u) => !haveUsers.has(u));
  if (add.length) await eventsApi.invite(id, add.map((userId) => ({ userId })));
  for (const inv of have) if (inv.userId && !want.has(inv.userId) && inv.status !== 'revoked') await eventsApi.revokeInvite(id, inv.id);
}

// ───────────────────────────── publish / lifecycle ─────────────────────────────

export type PublishResult = { status: EventDto['status']; inReview: boolean; event: EventDto };

/** Save everything, then POST /publish. `pending_review` means admins review it first. */
export async function publishRemote(id: string, source: SetupSource): Promise<PublishResult> {
  if (source === 'draft') await saveDraftRemote();
  else await syncSetup(id, 'event');
  const e = await enqueue(id, () => eventsApi.publish(id));
  const full = await fetchHostEvent(id).catch(() => e);
  storeHostEvent(full);
  return { status: full.status, inReview: full.status === 'pending_review', event: full };
}

export async function unpublishRemote(id: string) {
  await enqueue(id, () => eventsApi.unpublish(id));
  storeHostEvent(await fetchHostEvent(id));
}

/** 409 EVENT_NOT_DELETABLE / EVENT_HAS_ORDERS → the caller offers Cancel instead. */
export async function deleteEventRemote(id: string) {
  await enqueue(id, () => eventsApi.remove(id));
  snapshots.delete(id);
  lastDto.delete(id);
}
export const cannotDelete = (e: unknown) => isApiError(e) && (e.code === 'EVENT_NOT_DELETABLE' || e.code === 'EVENT_HAS_ORDERS');

export type CancellationPreview = {
  affectedOrders?: number;
  paidOrders?: number;
  paidTotal?: number;
  refundableOutstanding?: number;
  doorOrders?: number;
  doorCollected?: number;
  freeRegistrations?: number;
  organizerProcessingCost?: number;
};

export async function cancellationPreview(id: string) {
  return (await eventsApi.cancellationPreview(id)) as CancellationPreview;
}

/** Human summary of the cancellation preview for the confirm dialog. */
export function cancellationMessage(title: string, p: CancellationPreview | null) {
  if (!p) return `"${title}" will be cancelled. Sales and scanning stop.`;
  const money = (c?: number) => `$${toDollars(c).toFixed(2)}`;
  const parts: string[] = [];
  if (p.paidOrders) parts.push(`${p.paidOrders} paid order${p.paidOrders === 1 ? '' : 's'} (${money(p.paidTotal)}) will be refunded`);
  if (p.freeRegistrations) parts.push(`${p.freeRegistrations} free registration${p.freeRegistrations === 1 ? '' : 's'} will be cancelled`);
  if (p.doorOrders) parts.push(`${p.doorOrders} door order${p.doorOrders === 1 ? '' : 's'} (${money(p.doorCollected)}) to repay`);
  if (p.organizerProcessingCost) parts.push(`you bear ${money(p.organizerProcessingCost)} in processing costs`);
  return `"${title}" will be cancelled and sales and scanning stop.${parts.length ? ` ${parts.join('; ')}.` : ''}`;
}

export async function cancelEventRemote(id: string, reason?: string) {
  await enqueue(id, () => eventsApi.cancel(id, { confirm: true, reason }));
  snapshots.delete(id);
}

/** Single-field event PATCH (e.g. "Show attendees publicly" on View Event). */
export async function patchEventRemote(id: string, body: EventInput) {
  const dto = await enqueue(id, async () => {
    const snap = await ensureSnapshot(id);
    const res = await eventsApi.update(id, body);
    snap.event = eventInputFromDto(res);
    snap.version = res.version ?? snap.version;
    return res;
  });
  return dto;
}

// ───────────────────────────── fee preview / AI / comps ─────────────────────────────

export type TicketFeeLine = { buyerTotal: number; organizerNet: number; fees: number; valid: boolean; error?: string };

/** Per-ticket buyer total / organizer net (dollars) from GET /fee-preview for the given payer (default: the event's). */
export async function ticketFeePreview(eventId: string, payer?: 'buyer' | 'organizer') {
  const p = await eventsApi.feePreview(eventId);
  const opt = p.options.find((o) => o.payer === (payer ?? p.current)) ?? p.options[0];
  const out = new Map<string, TicketFeeLine>();
  opt?.tickets.forEach((t) =>
    out.set(t.ticketTypeId, {
      buyerTotal: toDollars(t.buyerTotal),
      organizerNet: toDollars(t.organizerNet),
      fees: toDollars(t.platformFee + t.processingFee),
      valid: t.valid,
      error: t.error,
    }),
  );
  return { lines: out, summary: p.summary, selectable: p.selectable, current: p.current };
}

const AI_SIZE: Record<string, string> = { Flyer: '1024x1024', Poster: '1024x1536', Story: '1024x1536' };
/** AI flyer for the draft (applied to the event by the server). 503 → not configured. */
export async function generateAiFlyer(id: string, prompt: string, kind: string) {
  const r = await eventsApi.aiFlyer(id, prompt, AI_SIZE[kind] ?? '1024x1024');
  const url = (r.url ?? (r as { flyer?: string }).flyer ?? (r as { publicUrl?: string }).publicUrl) as string | undefined;
  if (!url) throw new ApiError({ code: 'AI_EMPTY', message: 'The AI assistant returned no image. Try again.', status: 502 });
  snapshots.delete(id);
  return url;
}

/** POST /events/:id/complimentary — the recipient must be an existing Nest account. */
export async function sendComplimentaryRemote(eventId: string, body: { ticketTypeId: string; qty: number; userId?: string; email?: string; phone?: string }) {
  return api.post<OrderDto>(`/events/${eventId}/complimentary`, body);
}

/** GET /events/mine?tab= → app events (merged into the catalog); returns ids in server order. */
export async function myEventsRemote(tab: 'live' | 'drafts' | 'past', page = 1) {
  await loadTaxonomy('event_category').then((l) => setTaxonomyLabels('event_category', l), () => undefined);
  const r = await eventsApi.mine({ tab, page, limit: 50 });
  const store = useEventsStore.getState();
  const known = new Map(store.events.map((e) => [e.id, e]));
  const mapped = r.data.map((e) => {
    const item = mapEvent(e);
    const prev = known.get(e.id);
    // Keep host-side setup (face prices…) that a previous organizer screen loaded.
    return prev ? { ...prev, ...item, ticketTypes: prev.ticketTypes.length ? prev.ticketTypes : item.ticketTypes, checkout: prev.checkout ?? item.checkout } : item;
  });
  useEventsStore.setState((s) => {
    const byId = new Map(mapped.map((e) => [e.id, e]));
    return { events: [...s.events.map((e) => byId.get(e.id) ?? e), ...mapped.filter((e) => !known.has(e.id))] };
  });
  return { ids: mapped.map((e) => e.id), pagination: r.pagination };
}

export const eventStatus = (id: string) => lastDto.get(id)?.status;

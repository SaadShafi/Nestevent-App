import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { API_ENABLED } from '@/api/config';
import type { OrgBoost, OrgPromoCode, OrgSmsBlast, OrgTeamMember, OrgTrackingLink } from '@/api/ext/organizerBusiness';
import { BANK_ACCOUNTS, BOOSTS, PROMO_CODES, SMS_BLASTS, TEAM, TEAM_INVITES, TRACKING_LINKS, TRANSACTIONS } from '@/data/mock';
import type { BankAccount, Boost, CheckoutSettings, PromoCode, SmsBlast, TeamInvite, TeamMember, TicketGroup, TrackingLink, Transaction } from '@/data/types';
import { uid } from '@/lib/format';
import { zustandStorage } from '@/lib/storage';

/** Draft used by the multi-step Create Event wizard. */
export type EventDraft = {
  id: string;
  photos: string[];
  name: string;
  organizationId: string | null;
  description: string;
  startDate: string | null;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  venueName: string;
  location: string;
  coords: { latitude: number; longitude: number } | null;
  country: string;
  /** State / province (optional; older persisted drafts have none). */
  state?: string;
  city: string;
  zipcode: string;
  flyer: string | null;
  flyerMode: 'upload' | 'ai' | null;
  visibility: 'public' | 'private' | 'invite' | 'password';
  password: string;
  attendance: 'ticketed' | 'rsvp';
  ticketTypes: import('@/data/types').TicketType[];
  ticketGroups: TicketGroup[];
  /** Invite-Only events: users picked on Invite Guests. */
  invitedUserIds: string[];
  guestList: { enabled: boolean; capacity: string; eligibility: string; contactCapture: string; marketingConsent: string };
  boost: { duration: string; budget: string; start: string } | null;
  showAttendeesPublic: boolean;
  checkout: CheckoutSettings;
};

export const emptyCheckout = (): CheckoutSettings => ({ customFees: [], questions: [], confirmationMessage: '', termsOfService: '' });

export const emptyDraft = (): EventDraft => ({
  id: uid('ev'),
  photos: [],
  name: '',
  organizationId: null,
  description: '',
  startDate: null,
  endDate: null,
  startTime: null,
  endTime: null,
  venueName: '',
  location: '',
  coords: null,
  country: '',
  state: '',
  city: '',
  zipcode: '',
  flyer: null,
  flyerMode: null,
  visibility: 'public',
  password: '',
  attendance: 'ticketed',
  ticketTypes: [],
  ticketGroups: [],
  invitedUserIds: [],
  guestList: {
    enabled: true,
    capacity: '75',
    eligibility: 'Complete Public Profile + Profile Picture',
    contactCapture: 'Email + Phone',
    marketingConsent: 'Explicit Opt-In Required',
  },
  boost: null,
  showAttendeesPublic: true,
  checkout: emptyCheckout(),
});

/**
 * In API mode the lists below are loaded from the server (src/api/ext/organizerBusiness.ts) and carry a few
 * server-only extras (invite status, review state…); the offline build keeps the bundled mock data.
 */
type OrganizerState = {
  team: OrgTeamMember[];
  promoCodes: OrgPromoCode[];
  trackingLinks: OrgTrackingLink[];
  smsBlasts: OrgSmsBlast[];
  boosts: OrgBoost[];
  bankAccounts: BankAccount[];
  transactions: Transaction[];
  walletBalance: number;
  draft: EventDraft;
  /** Invitations to join other organizers' teams (Notifications → Team Invitation). */
  teamInvites: TeamInvite[];
  /** Door Manager mode: Home / Events show only the events this user scans tickets for. */
  doorMode: boolean;
  /** API (O5): only Door Manager roles — no host dashboard, so Door Manager mode can't be left. */
  doorOnly: boolean;
  respondToInvite: (id: string, accept: boolean) => void;
  setDoorMode: (on: boolean) => void;

  setDraft: (patch: Partial<EventDraft>) => void;
  resetDraft: () => void;
  loadDraftFromEvent: (event: import('@/data/types').EventItem) => void;

  addTeamMember: (m: Omit<TeamMember, 'id'>) => void;
  updateTeamMember: (m: TeamMember) => void;
  removeTeamMember: (id: string) => void;

  addPromo: (p: Omit<PromoCode, 'id' | 'uses' | 'revenue' | 'discounts' | 'conversion' | 'active'>) => PromoCode;
  togglePromo: (id: string) => void;
  updatePromo: (p: PromoCode) => void;

  addTrackingLink: (l: Pick<TrackingLink, 'name' | 'source' | 'eventId'>) => TrackingLink;
  updateTrackingLink: (id: string, patch: Partial<Pick<TrackingLink, 'name' | 'source'>>) => void;

  addSmsBlast: (b: Omit<SmsBlast, 'id' | 'sentAt' | 'status'>) => void;
  addBoost: (b: Omit<Boost, 'id' | 'createdAt' | 'status'>) => void;

  addBankAccount: (holder: string, number: string, extra?: { bankName?: string; routing?: string; isDefault?: boolean }) => void;
  removeBankAccount: (id: string) => void;
  /** Only links that have not generated sales can be deleted; returns false when refused. */
  removeTrackingLink: (id: string) => boolean;
  setDefaultBank: (id: string) => void;
  requestDeposit: (amount: number) => void;
  withdraw: (amount: number) => void;
};

export const useOrganizerStore = create<OrganizerState>()(
  persist(
    (set, get) => ({
      // API mode starts empty and is filled from the server; never show the demo data there.
      team: API_ENABLED ? [] : TEAM,
      promoCodes: API_ENABLED ? [] : PROMO_CODES,
      trackingLinks: API_ENABLED ? [] : TRACKING_LINKS,
      smsBlasts: API_ENABLED ? [] : SMS_BLASTS,
      boosts: API_ENABLED ? [] : BOOSTS,
      bankAccounts: API_ENABLED ? [] : BANK_ACCOUNTS,
      transactions: API_ENABLED ? [] : TRANSACTIONS,
      walletBalance: API_ENABLED ? 0 : 24554.96,
      draft: emptyDraft(),
      teamInvites: API_ENABLED ? [] : TEAM_INVITES,
      doorMode: false,
      doorOnly: false,
      respondToInvite: (id, accept) =>
        set((s) => ({
          teamInvites: s.teamInvites.map((i) => (i.id === id ? { ...i, status: accept ? 'accepted' : 'declined' } : i)),
          doorMode: accept ? true : s.doorMode,
        })),
      setDoorMode: (on) => set((s) => ({ doorMode: on || s.doorOnly })),

      setDraft: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
      resetDraft: () => set({ draft: emptyDraft() }),
      loadDraftFromEvent: (e) =>
        set({
          draft: {
            ...emptyDraft(),
            id: e.id,
            photos: e.gallery,
            name: e.title,
            organizationId: e.organizationId,
            description: e.description,
            startDate: e.startDate,
            endDate: e.endDate,
            startTime: e.startDate,
            endTime: e.endDate,
            venueName: e.venueName,
            location: e.address,
            coords: e.coords,
            country: e.country,
            state: e.state ?? '',
            city: e.city,
            zipcode: e.zipcode ?? '',
            // The real flyer when the server has one (the cover may be a photo); otherwise the cover, as before.
            flyer: e.flyer || e.cover,
            flyerMode: 'upload',
            visibility: e.visibility,
            password: e.password ?? '',
            attendance: e.attendance,
            ticketTypes: e.ticketTypes,
            ticketGroups: e.ticketGroups ?? [],
            invitedUserIds: e.invitedUserIds ?? [],
            guestList: { ...e.guestList, capacity: String(e.guestList.capacity) },
            showAttendeesPublic: e.showAttendeesPublic,
            checkout: e.checkout ?? emptyCheckout(),
          },
        }),

      addTeamMember: (m) => set((s) => ({ team: [...s.team, { ...m, id: uid('tm') }] })),
      updateTeamMember: (m) => set((s) => ({ team: s.team.map((t) => (t.id === m.id ? m : t)) })),
      removeTeamMember: (id) => set((s) => ({ team: s.team.filter((t) => t.id !== id) })),

      addPromo: (p) => {
        const promo: PromoCode = { ...p, id: uid('pc'), uses: 0, revenue: 0, discounts: 0, conversion: 0, active: true };
        set((s) => ({ promoCodes: [promo, ...s.promoCodes] }));
        return promo;
      },
      togglePromo: (id) => set((s) => ({ promoCodes: s.promoCodes.map((p) => (p.id === id ? { ...p, active: !p.active } : p)) })),
      updatePromo: (p) => set((s) => ({ promoCodes: s.promoCodes.map((x) => (x.id === p.id ? p : x)) })),

      addTrackingLink: (l) => {
        const slug = l.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || l.source;
        const link: TrackingLink = {
          ...l,
          id: uid('tl'),
          url: `nest.app/e/${l.eventId.replace('ev_', '')}?ref=${slug}`,
          createdAt: new Date().toISOString(),
          clicks: 0,
          sales: 0,
          revenue: 0,
          conversion: 0,
        };
        set((s) => ({ trackingLinks: [link, ...s.trackingLinks] }));
        return link;
      },
      updateTrackingLink: (id, patch) =>
        set((s) => ({ trackingLinks: s.trackingLinks.map((l) => (l.id === id ? { ...l, ...patch } : l)) })),

      addSmsBlast: (b) =>
        set((s) => ({ smsBlasts: [{ ...b, id: uid('s'), sentAt: new Date().toISOString(), status: 'active' }, ...s.smsBlasts] })),
      addBoost: (b) =>
        set((s) => ({ boosts: [{ ...b, id: uid('b'), createdAt: new Date().toISOString(), status: 'active' }, ...s.boosts] })),

      addBankAccount: (holder, number, extra) =>
        set((s) => {
          const makeDefault = extra?.isDefault ?? s.bankAccounts.length === 0;
          return {
            bankAccounts: [
              ...s.bankAccounts.map((b) => (makeDefault ? { ...b, isDefault: false } : b)),
              { id: uid('ba'), holder, number, bankName: extra?.bankName, routing: extra?.routing, isDefault: makeDefault },
            ],
          };
        }),
      removeBankAccount: (id) =>
        set((s) => {
          const rest = s.bankAccounts.filter((b) => b.id !== id);
          if (rest.length && !rest.some((b) => b.isDefault)) rest[0] = { ...rest[0], isDefault: true };
          return { bankAccounts: rest };
        }),
      removeTrackingLink: (id) => {
        const link = get().trackingLinks.find((l) => l.id === id);
        if (!link || link.sales > 0) return false;
        set((s) => ({ trackingLinks: s.trackingLinks.filter((l) => l.id !== id) }));
        return true;
      },
      setDefaultBank: (id) => set((s) => ({ bankAccounts: s.bankAccounts.map((b) => ({ ...b, isDefault: b.id === id })) })),
      requestDeposit: (amount) =>
        set((s) => ({
          transactions: [
            { id: uid('t'), name: 'Deposit request', avatar: s.bankAccounts[0]?.holder ? '' : '', role: 'Wallet', amount, at: new Date().toISOString(), status: 'pending' },
            ...s.transactions,
          ],
        })),
      withdraw: (amount) =>
        set((s) => ({
          walletBalance: +(s.walletBalance - amount).toFixed(2),
          transactions: [
            { id: uid('t'), name: 'Withdrawal', avatar: '', role: 'Bank transfer', amount: -amount, at: new Date().toISOString(), status: 'pending' },
            ...s.transactions,
          ],
        })),
    }),
    {
      name: 'nest.organizer',
      storage: zustandStorage,
      version: 3,
      // Server-backed lists are never persisted in API mode (they are re-fetched on every screen focus).
      partialize: (s) =>
        (API_ENABLED ? { draft: s.draft, doorMode: s.doorMode } : s) as OrganizerState,
      // v1: tracking links became event-scoped {name, source}; the draft gained checkout settings.
      // v2: the draft gained event-level ticket groups.
      migrate: (persisted, version) => {
        const s = persisted as OrganizerState;
        if (version < 1 && s) {
          s.trackingLinks = TRACKING_LINKS;
          s.draft = { ...emptyDraft(), ...s.draft, checkout: s.draft?.checkout ?? emptyCheckout() };
        }
        if (version < 2 && s?.draft) s.draft = { ...s.draft, ticketGroups: s.draft.ticketGroups ?? [] };
        // v3: invited guests on the draft; team invitations + Door Manager mode.
        if (version < 3 && s) {
          if (s.draft) s.draft = { ...s.draft, invitedUserIds: s.draft.invitedUserIds ?? [] };
          s.teamInvites = s.teamInvites ?? TEAM_INVITES;
          s.doorMode = s.doorMode ?? false;
        }
        return s;
      },
    },
  ),
);

/** Event ids the user manages at the door (accepted Door Manager invitations). */
export function doorEventIds(invites: TeamInvite[]) {
  return [...new Set(invites.filter((i) => i.status === 'accepted' && i.role === 'Door Manager').flatMap((i) => i.eventIds))];
}

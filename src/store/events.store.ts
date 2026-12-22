import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { API_ENABLED } from '@/api/config';
import { eventsApi } from '@/api/services/events';
import { organizationsApi } from '@/api/services/organizations';
import { currentTokens } from '@/api/session';
import { EVENTS, ORGANIZATIONS } from '@/data/mock';
import type { EventItem, Organization, TicketType } from '@/data/types';
import { zustandStorage } from '@/lib/storage';
import { lowestTicketPrice } from '@/lib/tickets';

export type EventFilters = {
  category: 'Events' | 'Organizations' | 'Users';
  location: string;
  date: string | null;
  priceMin: number;
  priceMax: number;
  distanceMin: number;
  distanceMax: number;
  /** API mode: coordinates of `location` (GPS fix or geocoded on Apply) — the centre of the distance band. */
  locationCoords?: { latitude: number; longitude: number } | null;
};

/** Upper end of the Filter sliders; a max at this value means "no limit" (API mode sends nothing). */
export const FILTER_PRICE_MAX = 500;
export const FILTER_DISTANCE_MAX = 500;

const MOCK_FILTERS: EventFilters = {
  category: 'Events',
  location: 'Celina, Delaware',
  date: null,
  priceMin: 150,
  priceMax: 250,
  distanceMin: 25,
  distanceMax: 40,
};

/** API mode: no location, price or distance limit until the user sets one (full slider ranges = unlimited). */
const NEUTRAL_FILTERS: EventFilters = {
  category: 'Events',
  location: '',
  date: null,
  priceMin: 0,
  priceMax: FILTER_PRICE_MAX,
  distanceMin: 0,
  distanceMax: FILTER_DISTANCE_MAX,
};

export const DEFAULT_FILTERS: EventFilters = API_ENABLED ? NEUTRAL_FILTERS : MOCK_FILTERS;

/** API mode "Recent Search": a snapshot of the user as shown in search results, so it renders without a lookup. */
export type RecentPerson = { id: string; name: string; avatar: string };

/** Server ids are 24-char hex; anything else is bundled mock data. */
const isServerId = (id: string) => /^[a-f0-9]{24}$/i.test(id);
const sameFilters = (a: EventFilters, b: EventFilters) =>
  (Object.keys(b) as (keyof EventFilters)[]).every((k) => k === 'category' || a[k] === b[k]);

const MOCK_EVENTS = new Map(EVENTS.map((e) => [e.id, e]));
const MOCK_ORGS = new Map(ORGANIZATIONS.map((o) => [o.id, o]));

type EventsState = {
  events: EventItem[];
  organizations: Organization[];
  favorites: string[];
  followedOrgs: string[];
  /** Mock mode: ids of people looked up from Search (resolved against the mock users). */
  recentSearches: string[];
  /** API mode: people looked up from Search, newest first. */
  recentPeople: RecentPerson[];
  filters: EventFilters;

  toggleFavorite: (eventId: string) => void;
  isFavorite: (eventId: string) => boolean;
  toggleFollowOrg: (orgId: string) => void;
  /** `person` (API mode) is stored as a snapshot in `recentPeople`. */
  addRecentSearch: (userId: string, person?: RecentPerson) => void;
  setFilters: (f: Partial<EventFilters>) => void;
  resetFilters: () => void;

  // Organizer mutations
  upsertEvent: (event: EventItem) => void;
  /** Insert or replace several events in one update. */
  upsertEvents: (events: EventItem[]) => void;
  /** Ids of deleted mock-catalog events, so they stay deleted across reloads. */
  deletedEventIds: string[];
  deleteEvent: (id: string) => void;
  /** Drop everything the user created or edited (account deletion). */
  resetCatalog: () => void;
  setEventStatus: (id: string, status: EventItem['status']) => void;
  upsertTicketType: (eventId: string, tt: TicketType) => void;
  /** Bump `sold` on purchased ticket types so limits / sold-out states reflect real sales. */
  recordSales: (eventId: string, lines: { ticketTypeId: string; qty: number }[]) => void;
  removeTicketType: (eventId: string, ttId: string) => void;
  upsertOrganization: (org: Organization) => void;
  getEvent: (id: string) => EventItem | undefined;
  getOrganization: (id: string) => Organization | undefined;
};

export const useEventsStore = create<EventsState>()(
  persist(
    (set, get) => ({
      // API mode starts empty: hydrateCatalog / search fill these from the server.
      events: API_ENABLED ? [] : EVENTS,
      organizations: API_ENABLED ? [] : ORGANIZATIONS,
      favorites: [],
      followedOrgs: [],
      recentSearches: API_ENABLED ? [] : ['u_talan', 'u_kesha', 'u_robert'],
      recentPeople: [],
      filters: DEFAULT_FILTERS,

      toggleFavorite: (eventId) => {
        const was = get().favorites.includes(eventId);
        set((s) => ({ favorites: was ? s.favorites.filter((f) => f !== eventId) : [...s.favorites, eventId] }));
        if (API_ENABLED && currentTokens())
          (was ? eventsApi.unfavorite(eventId) : eventsApi.favorite(eventId)).catch(() =>
            // Roll back the optimistic toggle.
            set((s) => ({ favorites: was ? [...s.favorites, eventId] : s.favorites.filter((f) => f !== eventId) })),
          );
      },
      isFavorite: (eventId) => get().favorites.includes(eventId),
      toggleFollowOrg: (orgId) => {
        const was = get().followedOrgs.includes(orgId);
        set((s) => ({ followedOrgs: was ? s.followedOrgs.filter((f) => f !== orgId) : [...s.followedOrgs, orgId] }));
        if (API_ENABLED && currentTokens())
          (was ? organizationsApi.unfollow(orgId) : organizationsApi.follow(orgId)).catch(() =>
            set((s) => ({ followedOrgs: was ? [...s.followedOrgs, orgId] : s.followedOrgs.filter((f) => f !== orgId) })),
          );
      },
      addRecentSearch: (userId, person) =>
        set((s) => ({
          recentSearches: [userId, ...s.recentSearches.filter((r) => r !== userId)].slice(0, 8),
          recentPeople: person ? [person, ...s.recentPeople.filter((r) => r.id !== userId)].slice(0, 8) : s.recentPeople,
        })),
      setFilters: (f) => set((s) => ({ filters: { ...s.filters, ...f } })),
      resetFilters: () => set({ filters: DEFAULT_FILTERS }),

      upsertEvent: (event) => get().upsertEvents([event]),
      upsertEvents: (incoming) =>
        set((s) => {
          const byId = new Map(incoming.map((e) => [e.id, e]));
          const known = new Set(s.events.map((e) => e.id));
          const events = [...incoming.filter((e) => !known.has(e.id)), ...s.events.map((e) => byId.get(e.id) ?? e)];
          // E3: a freshly loaded event's `viewer.favorited` (API mode) is the source of truth for the heart.
          const favorites = new Set(s.favorites);
          for (const e of incoming) {
            if (e.viewer?.favorited) favorites.add(e.id);
            else if (e.viewer) favorites.delete(e.id);
          }
          return { events, favorites: favorites.size === s.favorites.length && s.favorites.every((f) => favorites.has(f)) ? s.favorites : [...favorites] };
        }),
      deletedEventIds: [],
      deleteEvent: (id) =>
        set((s) => ({
          events: s.events.filter((e) => e.id !== id),
          deletedEventIds: MOCK_EVENTS.has(id) ? [...s.deletedEventIds, id] : s.deletedEventIds,
        })),
      resetCatalog: () =>
        set(
          API_ENABLED
            ? // The public catalog reloads from the server; drop the deleted account's searches too.
              { events: [], organizations: [], deletedEventIds: [], favorites: [], followedOrgs: [], recentSearches: [], recentPeople: [] }
            : { events: EVENTS, organizations: ORGANIZATIONS, deletedEventIds: [] },
        ),
      setEventStatus: (id, status) => set((s) => ({ events: s.events.map((e) => (e.id === id ? { ...e, status } : e)) })),
      upsertTicketType: (eventId, tt) =>
        set((s) => ({
          events: s.events.map((e) => {
            if (e.id !== eventId) return e;
            const exists = e.ticketTypes.some((t) => t.id === tt.id);
            const ticketTypes = exists ? e.ticketTypes.map((t) => (t.id === tt.id ? tt : t)) : [...e.ticketTypes, tt];
            return { ...e, ticketTypes, priceFrom: lowestTicketPrice(ticketTypes, e.priceFrom) };
          }),
        })),
      recordSales: (eventId, lines) =>
        set((s) => ({
          events: s.events.map((e) => {
            if (e.id !== eventId) return e;
            const qty = new Map(lines.map((l) => [l.ticketTypeId, l.qty]));
            return { ...e, ticketTypes: e.ticketTypes.map((t) => (qty.has(t.id) ? { ...t, sold: t.sold + qty.get(t.id)! } : t)) };
          }),
        })),
      removeTicketType: (eventId, ttId) =>
        set((s) => ({
          events: s.events.map((e) => {
            if (e.id !== eventId) return e;
            const ticketTypes = e.ticketTypes.filter((t) => t.id !== ttId);
            return { ...e, ticketTypes, priceFrom: lowestTicketPrice(ticketTypes, e.priceFrom) };
          }),
        })),
      upsertOrganization: (org) =>
        set((s) => {
          const exists = s.organizations.some((o) => o.id === org.id);
          return {
            organizations: exists ? s.organizations.map((o) => (o.id === org.id ? org : o)) : [org, ...s.organizations],
          };
        }),
      getEvent: (id) => get().events.find((e) => e.id === id),
      getOrganization: (id) => get().organizations.find((o) => o.id === id),
    }),
    {
      name: 'nest.events',
      storage: zustandStorage,
      // Untouched mock items always come from code so catalog updates ship. Persisted: user-created events and
      // organizations, edited mock items (store updates replace the object, so `!==` the mock means edited — e.g.
      // ticket types, checkout settings, sold counts) and deleted mock event ids.
      partialize: (s) => ({
        favorites: s.favorites,
        followedOrgs: s.followedOrgs,
        recentSearches: s.recentSearches,
        recentPeople: s.recentPeople,
        filters: s.filters,
        deletedEventIds: s.deletedEventIds,
        userEvents: s.events.filter((e) => MOCK_EVENTS.get(e.id) !== e),
        userOrganizations: s.organizations.filter((o) => MOCK_ORGS.get(o.id) !== o),
      }),
      merge: (persisted, current) => {
        const { userEvents = [], userOrganizations = [], ...rest } = (persisted ?? {}) as Partial<EventsState> & {
          userEvents?: EventItem[];
          userOrganizations?: Organization[];
        };
        if (API_ENABLED) {
          // Drop leftovers of an older mock build: demo filters, mock people ids and mock-catalog items.
          if (rest.filters && sameFilters(rest.filters, MOCK_FILTERS)) rest.filters = NEUTRAL_FILTERS;
          rest.recentSearches = [];
          return {
            ...current,
            ...rest,
            events: userEvents.filter((e) => isServerId(e.id)),
            organizations: userOrganizations.filter((o) => isServerId(o.id)),
          };
        }
        const deleted = new Set(rest.deletedEventIds ?? []);
        const eventOverrides = new Map(userEvents.map((e) => [e.id, e]));
        const orgOverrides = new Map(userOrganizations.map((o) => [o.id, o]));
        return {
          ...current,
          ...rest,
          events: [
            ...userEvents.filter((e) => !MOCK_EVENTS.has(e.id)),
            ...current.events.filter((e) => !deleted.has(e.id)).map((e) => eventOverrides.get(e.id) ?? e),
          ],
          organizations: [
            ...userOrganizations.filter((o) => !MOCK_ORGS.has(o.id)),
            ...current.organizations.map((o) => orgOverrides.get(o.id) ?? o),
          ],
        };
      },
    },
  ),
);

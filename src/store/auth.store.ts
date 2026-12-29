import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { API_ENABLED } from '@/api/config';
import { authApi } from '@/api/services/auth';
import { usersApi } from '@/api/services/users';
import { setSelfId } from '@/api/mappers';
import { unregisterPushDevice } from '@/api/push';
import { currentTokens } from '@/api/session';
import { ME } from '@/data/mock';
import type { Role, User } from '@/data/types';
import { DEFAULT_LOCATION_LABEL } from '@/lib/location';
import { zustandStorage } from '@/lib/storage';

import { useEventsStore } from './events.store';
import { useTicketsStore } from './tickets.store';

type Permissions = { bluetooth: boolean; notifications: boolean; location: boolean };

type AuthState = {
  hasSeenWalkthrough: boolean;
  role: Role | null;
  isAuthenticated: boolean;
  /** Onboarding steps completed after sign-up */
  interestsDone: boolean;
  profileDone: boolean;
  user: User;
  permissions: Permissions;
  pendingEmail: string | null;
  /**
   * The user has created an organization. Kept across sign-out / role switches so returning organizers
   * never repeat organization setup; prefer useHasOrganization() (also checks the persisted orgs) to read it.
   */
  organizationDone: boolean;
  pushEnabled: boolean;
  locationLabel: string;
  coords: { latitude: number; longitude: number } | null;
  /** "Browse Event" from onboarding — guest tabs without an account. */
  browseMode: boolean;
  /** API mode: my organizations and my role in each (GET /organizations/me). */
  orgMemberships: { id: string; role: 'owner' | 'event_manager' | 'door_manager' | null }[];
  /** Organization picked in the side menu's switcher; null = the default (first one I own). */
  activeOrganizationId: string | null;

  setWalkthroughSeen: () => void;
  setBrowseMode: (v: boolean) => void;
  setRole: (role: Role) => void;
  signIn: (email: string) => void;
  signUp: (data: Partial<User> & { email: string }) => void;
  socialSignIn: (provider: 'google' | 'apple') => void;
  completeInterests: (interests: string[]) => void;
  completeProfile: (data: Partial<User>) => void;
  setPermissions: (p: Partial<Permissions>) => void;
  updateUser: (data: Partial<User>) => void;
  setOrganizationDone: (v: boolean) => void;
  setPushEnabled: (v: boolean) => void;
  setLocation: (label: string, coords: { latitude: number; longitude: number } | null) => void;
  /** Organization switcher: the organization Organizer View works on. */
  setActiveOrganization: (id: string | null) => void;
  /** Flip to the organizer role — call only once an organization exists (Create Organization → Success). */
  becomeOrganizer: () => void;
  signOut: () => void;
  deleteAccount: () => void;
};

/** API mode: the signed-out / not-yet-loaded account — no mock person. applyMe() fills it from GET /users/me. */
export const BLANK_USER: User = {
  id: 'me',
  firstName: '',
  lastName: '',
  displayName: '',
  email: '',
  phone: '',
  avatar: '',
  bio: '',
  location: '',
  role: 'guest',
  posts: 0,
  followers: 0,
  following: 0,
  socials: {},
  interests: [],
};
const INITIAL_USER = API_ENABLED ? BLANK_USER : ME;
/** API mode starts with no location ("Set location") until the profile or the device provides one. */
const INITIAL_LOCATION = API_ENABLED ? '' : DEFAULT_LOCATION_LABEL;

/** "City, Region, Country" → PATCH /users/me location (city = first part, country = last part). */
function syncLocation(label: string, coords: { latitude: number; longitude: number } | null) {
  const parts = label.split(',').map((p) => p.trim()).filter(Boolean);
  const city = parts[0];
  const country = parts.length > 1 ? parts[parts.length - 1] : undefined;
  // PATCH replaces the whole location object — keep the saved street address / zipcode.
  return usersApi
    .me()
    .then((me) =>
      usersApi.updateMe({
        location: {
          address: me.location?.address,
          zipcode: me.location?.zipcode,
          // keep the saved state / region: PATCH replaces the whole location object
          state: me.location?.state,
          city,
          country,
          lat: coords?.latitude,
          lng: coords?.longitude,
        },
      }),
    )
    .catch(() => undefined);
}

/**
 * PATCH /users/me with the profile fields in `data`; throws the API error (VALIDATION_ERROR → show it under the fields).
 * Avatars go through media upload, not this call.
 */
export function saveProfileRemote(data: Partial<User>) {
  const body: Parameters<typeof usersApi.updateMe>[0] = {};
  if (data.firstName !== undefined) body.firstName = data.firstName;
  if (data.lastName !== undefined) body.lastName = data.lastName;
  if (data.displayName !== undefined) body.displayName = data.displayName;
  if (data.bio !== undefined) body.bio = data.bio;
  if (data.title !== undefined) body.title = data.title;
  if (data.socials !== undefined) body.socials = data.socials;
  if (data.city !== undefined || data.country !== undefined || data.state !== undefined || data.zipcode !== undefined || data.location !== undefined)
    body.location = { city: data.city, country: data.country, state: data.state, zipcode: data.zipcode, address: data.location };
  if (!Object.keys(body).length) return Promise.resolve();
  return usersApi.updateMe(body).then(() => undefined);
}
/** Fire-and-forget variant for background syncs. */
function syncProfile(data: Partial<User>) {
  return saveProfileRemote(data).catch(() => undefined);
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      hasSeenWalkthrough: false,
      role: null,
      isAuthenticated: false,
      interestsDone: false,
      profileDone: false,
      user: INITIAL_USER,
      permissions: { bluetooth: false, notifications: false, location: false },
      pendingEmail: null,
      organizationDone: false,
      pushEnabled: true,
      locationLabel: INITIAL_LOCATION,
      coords: null,
      browseMode: false,
      orgMemberships: [],
      activeOrganizationId: null,

      setWalkthroughSeen: () => set({ hasSeenWalkthrough: true }),
      setBrowseMode: (v) => set({ browseMode: v, role: v ? 'guest' : null }),
      setRole: (role) => {
        if (API_ENABLED && currentTokens()) void usersApi.setMode(role === 'organizer' ? 'host' : 'guest').catch(() => undefined);
        set((s) => ({ role, user: { ...s.user, role } }));
      },
      signIn: (email) =>
        set((s) => ({ isAuthenticated: true, browseMode: false, interestsDone: true, profileDone: true, user: { ...s.user, email } })),
      signUp: (data) => set((s) => ({ pendingEmail: data.email, user: { ...s.user, ...data } })),
      socialSignIn: () => set({ isAuthenticated: true, browseMode: false, interestsDone: true, profileDone: true }),
      completeInterests: (interests) => {
        if (API_ENABLED && currentTokens()) void usersApi.setInterests(interests).catch(() => undefined);
        set((s) => ({ interestsDone: true, user: { ...s.user, interests } }));
      },
      completeProfile: (data) => {
        if (API_ENABLED && currentTokens()) void syncProfile(data);
        set((s) => ({ profileDone: true, isAuthenticated: true, user: { ...s.user, ...data } }));
      },
      setPermissions: (p) => set((s) => ({ permissions: { ...s.permissions, ...p } })),
      updateUser: (data) => {
        if (API_ENABLED && currentTokens()) void syncProfile(data);
        set((s) => ({ user: { ...s.user, ...data } }));
      },
      setOrganizationDone: (v) => set({ organizationDone: v }),
      setActiveOrganization: (id) => set({ activeOrganizationId: id }),
      setPushEnabled: (v) => set({ pushEnabled: v }),
      setLocation: (label, coords) => {
        if (API_ENABLED && currentTokens() && label) {
          void syncLocation(label, coords);
          // The profile location is the same record server-side — keep the profile's pin row in step.
          const parts = label.split(',').map((p) => p.trim()).filter(Boolean);
          set((s) => ({ user: { ...s.user, location: label, city: parts[0], country: parts.length > 1 ? parts[parts.length - 1] : undefined } }));
        }
        set({ locationLabel: label, coords });
      },
      becomeOrganizer: () => {
        // Same as setRole: the server's preferred mode must follow, or the next GET /users/me flips back to guest.
        if (API_ENABLED && currentTokens()) void usersApi.setMode('host').catch(() => undefined);
        set((s) => ({ role: 'organizer', organizationDone: true, user: { ...s.user, role: 'organizer' } }));
      },
      signOut: () => {
        if (API_ENABLED) {
          // Revoke the refresh token server-side (best effort) and drop the previous account's tickets/orders.
          const tokens = currentTokens();
          // A8: remove this device's push token first (needs the access token), then end the session.
          if (tokens) void unregisterPushDevice().finally(() => authApi.logout(tokens.refreshToken).catch(() => undefined));
          useTicketsStore.setState({ myTickets: [], orders: [], soldTickets: [] });
          setSelfId(null);
          void import('@/lib/socialAuth').then((m) => m.signOutGoogle());
          // Don't keep the previous account's name / avatar / location around for the next sign-in.
          set({ user: BLANK_USER, locationLabel: INITIAL_LOCATION, coords: null, orgMemberships: [], activeOrganizationId: null });
        }
        set({ isAuthenticated: false, browseMode: false, role: null, interestsDone: false, profileDone: false, pendingEmail: null });
      },
      deleteAccount: () => {
        // Organizations/events the account created live in the events store; leaving them would make the next
        // sign-up on this device look like it already has an organization.
        useEventsStore.getState().resetCatalog();
        set({
          isAuthenticated: false,
          role: null,
          interestsDone: false,
          profileDone: false,
          organizationDone: false,
          orgMemberships: [],
          activeOrganizationId: null,
          user: INITIAL_USER,
          pendingEmail: null,
          ...(API_ENABLED ? { locationLabel: INITIAL_LOCATION, coords: null } : null),
        });
      },
    }),
    {
      name: 'nest.auth',
      storage: zustandStorage,
      // API mode: drop the mock account / demo city persisted by an older mock build (mock mode merges as before).
      merge: (persisted, current) => {
        const p = { ...((persisted ?? {}) as Partial<AuthState>) };
        if (API_ENABLED) {
          if (p.user && (p.user.email === ME.email || p.user.displayName === ME.displayName)) p.user = BLANK_USER;
          if (p.locationLabel === DEFAULT_LOCATION_LABEL && !p.coords) p.locationLabel = '';
        }
        return { ...current, ...p };
      },
    },
  ),
);

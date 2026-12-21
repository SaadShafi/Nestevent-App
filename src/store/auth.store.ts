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
import { zustandStorage } from '@/lib/storage';

import { useEventsStore } from './events.store';
import { useTicketsStore } from './tickets.store';

type Permissions = { contacts: boolean; bluetooth: boolean; notifications: boolean; location: boolean };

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
  /** Flip to the organizer role — call only once an organization exists (Create Organization → Success). */
  becomeOrganizer: () => void;
  signOut: () => void;
  deleteAccount: () => void;
};

/** Push profile edits to PATCH /users/me. Avatars go through media upload, not this call (see API_GAPS.md). */
function syncProfile(data: Partial<User>) {
  const body: Parameters<typeof usersApi.updateMe>[0] = {};
  if (data.firstName !== undefined) body.firstName = data.firstName;
  if (data.lastName !== undefined) body.lastName = data.lastName;
  if (data.displayName !== undefined) body.displayName = data.displayName;
  if (data.bio !== undefined) body.bio = data.bio;
  if (data.title !== undefined) body.title = data.title;
  if (data.socials !== undefined) body.socials = data.socials;
  if (data.city !== undefined || data.country !== undefined || data.zipcode !== undefined || data.location !== undefined)
    body.location = { city: data.city, country: data.country, zipcode: data.zipcode, address: data.location };
  if (!Object.keys(body).length) return Promise.resolve();
  return usersApi.updateMe(body).catch(() => undefined);
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      hasSeenWalkthrough: false,
      role: null,
      isAuthenticated: false,
      interestsDone: false,
      profileDone: false,
      user: ME,
      permissions: { contacts: false, bluetooth: false, notifications: false, location: false },
      pendingEmail: null,
      organizationDone: false,
      pushEnabled: true,
      locationLabel: 'Indio, California, USA',
      coords: null,
      browseMode: false,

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
      setPushEnabled: (v) => set({ pushEnabled: v }),
      setLocation: (label, coords) => set({ locationLabel: label, coords }),
      becomeOrganizer: () => set((s) => ({ role: 'organizer', organizationDone: true, user: { ...s.user, role: 'organizer' } })),
      signOut: () => {
        if (API_ENABLED) {
          // Revoke the refresh token server-side (best effort) and drop the previous account's tickets/orders.
          const tokens = currentTokens();
          // A8: remove this device's push token first (needs the access token), then end the session.
          if (tokens) void unregisterPushDevice().finally(() => authApi.logout(tokens.refreshToken).catch(() => undefined));
          useTicketsStore.setState({ myTickets: [], orders: [], soldTickets: [] });
          setSelfId(null);
          void import('@/lib/socialAuth').then((m) => m.signOutGoogle());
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
          user: ME,
          pendingEmail: null,
        });
      },
    }),
    { name: 'nest.auth', storage: zustandStorage },
  ),
);

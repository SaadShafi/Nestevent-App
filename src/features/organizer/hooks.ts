import { API_ENABLED, myOrganizationIds } from '@/api';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useAuthStore, useEventsStore, useOrganizerStore } from '@/store';

/**
 * Organizer-side store selectors.
 *
 * These return *derived arrays*; with zustand v5 (useSyncExternalStore) a selector that
 * builds a new array on every call causes "Maximum update depth exceeded". `useShallow`
 * keeps the previous result while the members are the same, so screens stay stable.
 */

/** Organizations owned by the current (organizer) user; the one picked in the organization switcher comes first. */
export function useMyOrganizations() {
  const activeId = useAuthStore((s) => s.activeOrganizationId);
  const orgs = useEventsStore(useShallow((s) => s.organizations.filter((o) => o.ownerId === 'me')));
  return useMemo(() => {
    const active = activeId ? orgs.find((o) => o.id === activeId) : undefined;
    return active ? [active, ...orgs.filter((o) => o !== active)] : orgs;
  }, [orgs, activeId]);
}

/**
 * Events belonging to the organizer's organizations (owned, or a team member of — API mode). O5: organizations
 * where I'm only a Door Manager are left out; their events live in Door Manager mode. Once an organization is
 * picked in the side menu's switcher, only that organization's events are shown.
 */
export function useMyEvents() {
  const activeId = useAuthStore((s) => s.activeOrganizationId);
  const doorOrgIds = useOrganizerStore(
    useShallow((s) => (API_ENABLED ? s.teamInvites.filter((i) => i.status === 'accepted' && i.role === 'Door Manager').map((i) => i.organizationId) : [])),
  );
  return useEventsStore(
    useShallow((s) => {
      const mine = new Set([...s.organizations.filter((o) => o.ownerId === 'me').map((o) => o.id), ...(API_ENABLED ? myOrganizationIds() : [])]);
      doorOrgIds.forEach((id) => mine.delete(id));
      if (activeId && mine.has(activeId)) return s.events.filter((e) => e.organizationId === activeId);
      return s.events.filter((e) => mine.has(e.organizationId));
    }),
  );
}

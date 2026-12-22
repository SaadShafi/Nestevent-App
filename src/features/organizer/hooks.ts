import { API_ENABLED, myOrganizationIds } from '@/api';
import { useShallow } from 'zustand/react/shallow';

import { useEventsStore, useOrganizerStore } from '@/store';

/**
 * Organizer-side store selectors.
 *
 * These return *derived arrays*; with zustand v5 (useSyncExternalStore) a selector that
 * builds a new array on every call causes "Maximum update depth exceeded". `useShallow`
 * keeps the previous result while the members are the same, so screens stay stable.
 */

/** Organizations owned by the current (organizer) user. */
export function useMyOrganizations() {
  return useEventsStore(useShallow((s) => s.organizations.filter((o) => o.ownerId === 'me')));
}

/**
 * Events belonging to the organizer's organizations (owned, or a team member of — API mode). O5: organizations
 * where I'm only a Door Manager are left out; their events live in Door Manager mode.
 */
export function useMyEvents() {
  const doorOrgIds = useOrganizerStore(
    useShallow((s) => (API_ENABLED ? s.teamInvites.filter((i) => i.status === 'accepted' && i.role === 'Door Manager').map((i) => i.organizationId) : [])),
  );
  return useEventsStore(
    useShallow((s) => {
      const mine = new Set([...s.organizations.filter((o) => o.ownerId === 'me').map((o) => o.id), ...(API_ENABLED ? myOrganizationIds() : [])]);
      doorOrgIds.forEach((id) => mine.delete(id));
      return s.events.filter((e) => mine.has(e.organizationId));
    }),
  );
}

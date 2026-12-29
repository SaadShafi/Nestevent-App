import { useMemo } from 'react';

import { API_ENABLED } from '@/api/config';
import type { Organization } from '@/data/types';
import { useAuthStore, useEventsStore } from '@/store';

/**
 * Organizations the user can run from Organizer View (owner or event manager), and the one Organizer View works on.
 * The side menu's organization switcher reads this; picking one stores it as `activeOrganizationId`, which the
 * dashboard, wallet, events list and event wizard follow.
 */
export function useOrganizationSwitcher() {
  const memberships = useAuthStore((s) => s.orgMemberships);
  const activeId = useAuthStore((s) => s.activeOrganizationId);
  const setActive = useAuthStore((s) => s.setActiveOrganization);
  const organizations = useEventsStore((s) => s.organizations);

  const list = useMemo<Organization[]>(() => {
    if (!API_ENABLED) return organizations.filter((o) => o.ownerId === 'me');
    const byId = new Map(organizations.map((o) => [o.id, o]));
    // Owner organizations first, then the ones I manage as event manager. Door Manager orgs are not switchable (O5).
    const managed = [...memberships.filter((m) => m.role === 'owner'), ...memberships.filter((m) => m.role === 'event_manager')];
    return managed.map((m) => byId.get(m.id)).filter((o): o is Organization => !!o);
  }, [memberships, organizations]);

  const active = list.find((o) => o.id === activeId) ?? list[0];
  return { organizations: list, active, setActive };
}

import { useMemo } from 'react';

import { ORGANIZATIONS } from '@/data/mock';
import type { Organization } from '@/data/types';
import { useAuthStore, useEventsStore } from '@/store';

/**
 * The mock catalog seeds two demo organizations owned by 'me' (NightBloom, Timeless) for every install,
 * so "owns an organization" has to mean an organization the user actually created — otherwise a brand-new
 * guest tapping Become Organizer would skip organization creation entirely.
 */
const DEMO_ORG_IDS = new Set(ORGANIZATIONS.map((o) => o.id));

function ownsCreatedOrganization(organizations: Organization[]) {
  return organizations.some((o) => o.ownerId === 'me' && !DEMO_ORG_IDS.has(o.id));
}

/**
 * Whether the user has finished organizer setup: they created an organization (persisted in events.store),
 * or organizationDone was set by an earlier install whose org predates persistence.
 */
export function useHasOrganization() {
  const organizations = useEventsStore((s) => s.organizations);
  const organizationDone = useAuthStore((s) => s.organizationDone);
  return useMemo(() => organizationDone || ownsCreatedOrganization(organizations), [organizationDone, organizations]);
}

/** Non-hook variant for event handlers (sign-in, role switches) that run after a store write. */
export function hasOrganizationNow() {
  return useAuthStore.getState().organizationDone || ownsCreatedOrganization(useEventsStore.getState().organizations);
}

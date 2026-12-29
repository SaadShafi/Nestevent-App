import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { create } from 'zustand';

import { API_ENABLED, errorMessage, primaryOrganization } from '@/api';
import { dashboardRemote, syncDoorAccess } from '@/api/ext/organizerBusiness';
import type { OrganizationDashboardDto } from '@/api/types';
import { useAuthStore } from '@/store';

type DashboardState = { data: OrganizationDashboardDto | null; loading: boolean; error?: string };
/** Shared by the header tiles and the Home tabs so one focus = one request. */
const useDashboardStore = create<DashboardState>()(() => ({ data: null, loading: false }));

let inFlight: Promise<void> | null = null;
async function load() {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    useDashboardStore.setState({ loading: true });
    try {
      // Door Manager roles first: they decide whether Home shows the dashboard at all.
      const { managesAny } = await syncDoorAccess().catch(() => ({ managesAny: true }));
      if (!managesAny || !primaryOrganization()) {
        useDashboardStore.setState({ data: null, error: undefined });
        return;
      }
      useDashboardStore.setState({ data: await dashboardRemote(), error: undefined });
    } catch (e) {
      useDashboardStore.setState({ error: errorMessage(e, 'Could not load your dashboard') });
    } finally {
      useDashboardStore.setState({ loading: false });
      inFlight = null;
    }
  })();
  return inFlight;
}

/**
 * GET /organizations/:orgId/dashboard (totals, last 30 days, upcoming events) for the organizer Home.
 * `refresh` = true reloads on every focus (only the Home screen does this).
 */
export function useRemoteDashboard(refresh = false) {
  const state = useDashboardStore();
  useFocusEffect(
    useCallback(() => {
      if (API_ENABLED && refresh) void load();
    }, [refresh]),
  );
  // Organization switcher: show the picked organization's numbers right away (not the previous one's).
  const activeId = useAuthStore((s) => s.activeOrganizationId);
  const seen = useRef(activeId);
  useEffect(() => {
    if (seen.current === activeId) return;
    seen.current = activeId;
    if (!API_ENABLED || !refresh) return;
    useDashboardStore.setState({ data: null });
    void (inFlight ?? Promise.resolve()).then(load);
  }, [activeId, refresh]);
  return { enabled: API_ENABLED, ...state, reload: load };
}

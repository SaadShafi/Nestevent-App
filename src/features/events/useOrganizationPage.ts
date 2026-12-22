import { useEffect, useMemo, useState } from 'react';

import { API_ENABLED, eventsApi, mapEvent, mapOrganization, organizationsApi } from '@/api';
import type { EventItem } from '@/data/types';
import { isEventPast } from '@/lib/eventStatus';
import { useEventsStore } from '@/store';

/**
 * Public organization page data. API mode refreshes the organization (owner id, share link) and loads its
 * upcoming and past events (E4: GET /events?organizationId=&scope=past); mock mode reads the local catalog.
 */
export function useOrganizationPage(id: string | undefined) {
  const events = useEventsStore((s) => s.events);
  const [remote, setRemote] = useState<{ upcoming: string[]; past: string[] } | null>(null);

  useEffect(() => {
    if (!API_ENABLED || !id) return;
    let cancelled = false;
    organizationsApi
      .get(id)
      .then((dto) => {
        const st = useEventsStore.getState();
        const prev = st.getOrganization(id);
        // The public endpoint may omit my membership; keep what GET /organizations/me gave us.
        st.upsertOrganization({ ...prev, ...mapOrganization(dto), myMembership: dto.myMembership ?? prev?.myMembership });
      })
      .catch(() => undefined);
    Promise.all([eventsApi.list({ organizationId: id, limit: 50 }), eventsApi.list({ organizationId: id, scope: 'past', limit: 50 })])
      .then(([up, past]) => {
        if (cancelled) return;
        useEventsStore.getState().upsertEvents([...up.data, ...past.data].map(mapEvent));
        setRemote({ upcoming: up.data.map((e) => e.id), past: past.data.map((e) => e.id) });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [id]);

  return useMemo(() => {
    if (remote) {
      const byId = new Map(events.map((e) => [e.id, e]));
      const pick = (ids: string[]) => ids.map((x) => byId.get(x)).filter((e): e is EventItem => !!e);
      return { upcoming: pick(remote.upcoming), past: pick(remote.past) };
    }
    const mine = events.filter((e) => e.organizationId === id && e.status !== 'draft');
    return { upcoming: mine.filter((e) => !isEventPast(e)), past: mine.filter((e) => isEventPast(e)).reverse() };
  }, [events, id, remote]);
}

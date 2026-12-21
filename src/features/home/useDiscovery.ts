import { useCallback, useEffect, useRef, useState } from 'react';

import { API_ENABLED, errorMessage, loadTaxonomy } from '@/api';
import { discoveryPage, topOrganizersRemote, type DiscoveryTab } from '@/api/ext/guest';
import { useAuthStore } from '@/store';

/** Home "Explore" tabs in API mode: the discovery lists first, then the event categories (taxonomy keys). */
export type HomeTab = { key: string; label: string; source: DiscoveryTab; category?: string };

const BASE_TABS: HomeTab[] = [
  { key: 'foryou', label: 'For You', source: 'foryou' },
  { key: 'featured', label: 'Featured', source: 'featured' },
  { key: 'following', label: 'Following', source: 'following' },
  { key: 'tonight', label: 'Tonight', source: 'tonight' },
];

/**
 * API mode Home data: top organizers strip, the tab list, and the selected tab's events (ids in server order,
 * paged). Mock mode never calls it with `enabled`.
 */
export function useDiscovery(tabKey: string, enabled = API_ENABLED) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const coords = useAuthStore((s) => s.coords);
  const [tabs, setTabs] = useState<HomeTab[]>(BASE_TABS);
  const [orgIds, setOrgIds] = useState<string[] | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [next, setNext] = useState<string | number | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const req = useRef(0);

  // "Following" needs an account; categories come from the taxonomy (keys for the API, labels to show).
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    // For You and Following are personal (need a session); browse mode starts on Featured.
    const base = BASE_TABS.filter((t) => isAuthenticated || (t.source !== 'following' && t.source !== 'foryou'));
    setTabs(base);
    loadTaxonomy('event_category')
      .then((list) => live && setTabs([...base, ...list.map((c) => ({ key: `cat:${c.key}`, label: c.label, source: 'category' as const, category: c.key }))]))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [enabled, isAuthenticated]);

  const tab = tabs.find((t) => t.key === tabKey) ?? tabs[0] ?? BASE_TABS[1]!;
  const loc = coords ? { lat: coords.latitude, lng: coords.longitude } : null;
  const locKey = loc ? `${loc.lat.toFixed(2)},${loc.lng.toFixed(2)}` : '';

  const loadFirst = useCallback(
    async (pull = false) => {
      if (!enabled) return;
      const n = ++req.current;
      if (pull) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [page] = await Promise.all([
          discoveryPage(tab.source, { category: tab.category, coords: loc }),
          pull || orgIds === null ? topOrganizersRemote().then(setOrgIds, () => undefined) : undefined,
        ]);
        if (n !== req.current) return;
        setIds(page.ids);
        setNext(page.next);
      } catch (e) {
        if (n !== req.current) return;
        setIds([]);
        setNext(null);
        setError(errorMessage(e, 'Could not load events'));
      } finally {
        if (n === req.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, tab.key, locKey],
  );

  useEffect(() => {
    void loadFirst();
  }, [loadFirst]);

  const loadMore = async () => {
    if (!enabled || next == null || loadingMore) return;
    const n = req.current;
    setLoadingMore(true);
    try {
      const page = await discoveryPage(tab.source, { cursor: next, category: tab.category, coords: loc });
      if (n !== req.current) return;
      setIds((cur) => [...cur, ...page.ids.filter((id) => !cur.includes(id))]);
      setNext(page.next);
    } catch {
      // Keep what we have; the button stays for another try.
    } finally {
      setLoadingMore(false);
    }
  };

  return { tabs, tab, orgIds, ids, hasMore: next != null, loading, loadingMore, refreshing, error, refresh: () => loadFirst(true), retry: () => loadFirst(), loadMore };
}

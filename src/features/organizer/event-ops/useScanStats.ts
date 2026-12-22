import { useCallback, useEffect, useState } from 'react';

import { API_ENABLED, emitRealtime, onRealtime, onRealtimeStatus, scanningApi } from '@/api';
import type { ScanStatsDto } from '@/api/types';

/**
 * D2/D3 live check-in counts `{total, scanned, remaining}`: GET /events/:id/scan/stats, then `door:join`
 * so the server pushes `scan:update` after every admission (from any scanner). API mode only.
 */
export function useScanStats(eventId: string | undefined) {
  const [stats, setStats] = useState<ScanStatsDto | null>(null);

  const refresh = useCallback(() => {
    if (!API_ENABLED || !eventId) return;
    scanningApi.stats(eventId).then(setStats, () => undefined);
  }, [eventId]);

  useEffect(() => {
    if (!API_ENABLED || !eventId) return;
    refresh();
    const join = () => emitRealtime<ScanStatsDto>('door:join', { eventId }).then(setStats, () => undefined);
    void join();
    const offStatus = onRealtimeStatus((connected) => connected && void join());
    const offUpdate = onRealtime<ScanStatsDto & { eventId?: string }>('scan:update', (p) => {
      if (p.eventId === eventId) setStats({ total: p.total, scanned: p.scanned, remaining: p.remaining });
    });
    return () => {
      offStatus();
      offUpdate();
      emitRealtime('door:leave', { eventId }).catch(() => undefined);
    };
  }, [eventId, refresh]);

  return { stats, refresh };
}

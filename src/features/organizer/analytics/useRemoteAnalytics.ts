import { useEffect, useState } from 'react';

import { API_ENABLED, errorMessage, toDollars } from '@/api';
import { eventAnalyticsRemote, lastDays, orgAnalyticsRemote, type SeriesPointDto } from '@/api/ext/organizerBusiness';

/** Analytics normalized to dollars, for one event (GET /events/:id/analytics) or the whole organization. */
export type AnalyticsView = {
  revenue: number;
  views: number;
  tickets: number;
  orders: number;
  /** Percent (server `conversionRate`). */
  conversion: number;
  promoRevenue: number;
  series: (Omit<SeriesPointDto, 'revenue'> & { revenue: number })[];
  topTicketTypes: { name: string; tickets: number; revenue: number }[];
  range: { from: string; to: string };
};

export function useRemoteAnalytics(eventId: string | null | undefined, days: number) {
  const [data, setData] = useState<AnalyticsView | null>(null);
  const [loading, setLoading] = useState(API_ENABLED);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!API_ENABLED) return;
    let alive = true;
    setLoading(true);
    const range = lastDays(days);
    const req = eventId
      ? eventAnalyticsRemote(eventId, range).then((a): AnalyticsView => {
          const s = a.summary ?? {};
          return {
            revenue: toDollars(s.revenue ?? a.totals?.revenue),
            views: s.views ?? a.totals?.views ?? 0,
            tickets: s.ticketsSold ?? a.totals?.tickets ?? 0,
            orders: s.orders ?? a.totals?.orders ?? 0,
            conversion: s.conversionRate ?? a.totals?.conversionRate ?? 0,
            promoRevenue: toDollars(a.totals?.promoRevenue),
            series: (a.series ?? []).map((p) => ({ ...p, revenue: toDollars(p.revenue) })),
            topTicketTypes: (a.topTicketTypes ?? []).map((t) => ({ name: t.name, tickets: t.tickets ?? 0, revenue: toDollars(t.revenue) })),
            range: a.range ?? range,
          };
        })
      : orgAnalyticsRemote(range).then((a): AnalyticsView => {
          const t = a.totals ?? {};
          return {
            revenue: toDollars(t.revenue),
            views: t.views ?? 0,
            tickets: t.tickets ?? 0,
            orders: t.orders ?? 0,
            conversion: t.conversionRate ?? 0,
            promoRevenue: toDollars(t.promoRevenue),
            series: (a.series ?? []).map((p) => ({ ...p, revenue: toDollars(p.revenue) })),
            topTicketTypes: [],
            range: a.range ?? range,
          };
        });
    req.then(
      (v) => {
        if (!alive) return;
        setData(v);
        setError(undefined);
      },
      (e) => alive && setError(errorMessage(e, 'Could not load analytics')),
    ).finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [eventId, days]);

  return { enabled: API_ENABLED, data, loading, error };
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "2026-09-01" → "Tue" (parsed as a calendar date, not UTC midnight). */
export function weekdayLabel(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return DAY_NAMES[new Date(y!, (m ?? 1) - 1, d ?? 1).getDay()]!;
}

import { useEffect, useState } from 'react';

import { API_ENABLED, errorMessage, toDollars } from '@/api';
import { eventAnalyticsRemote, lastDays, orgAnalyticsRemote, type SeriesPointDto } from '@/api/ext/organizerBusiness';
import type { ComparisonDto } from '@/api/types';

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
  /** X6: percent change vs the previous equal-length period (`conversionRate` in percentage points); null = no baseline. */
  change: ComparisonDto['change'];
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
          const s = a.summary;
          return {
            revenue: toDollars(s.revenue),
            views: s.views,
            tickets: s.ticketsSold,
            orders: s.orders,
            conversion: s.conversionRate,
            promoRevenue: toDollars(a.totals.promoRevenue),
            series: a.series.map((p) => ({ ...p, revenue: toDollars(p.revenue) })),
            topTicketTypes: a.topTicketTypes.map((t) => ({ name: t.name, tickets: t.tickets, revenue: toDollars(t.revenue) })),
            range: a.range,
            change: a.comparison.change,
          };
        })
      : orgAnalyticsRemote(range).then((a): AnalyticsView => {
          const t = a.totals;
          return {
            revenue: toDollars(t.revenue),
            views: t.views,
            tickets: t.tickets,
            orders: t.orders,
            conversion: t.conversionRate,
            promoRevenue: toDollars(t.promoRevenue),
            series: a.series.map((p) => ({ ...p, revenue: toDollars(p.revenue) })),
            topTicketTypes: [],
            range: a.range,
            change: a.comparison.change,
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

/** "+12%" / "−4%" for a percent change; null when there is no previous value to compare with. */
export function formatChange(pct: number | null | undefined, unit = '%') {
  if (pct == null) return null;
  const rounded = Math.round(pct * 10) / 10;
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : ''}${Math.abs(rounded)}${unit}`;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "2026-09-01" → "Tue" (parsed as a calendar date, not UTC midnight). */
export function weekdayLabel(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return DAY_NAMES[new Date(y!, (m ?? 1) - 1, d ?? 1).getDay()]!;
}

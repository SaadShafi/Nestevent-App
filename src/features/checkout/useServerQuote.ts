import { useCallback, useEffect, useRef, useState } from 'react';

import { API_ENABLED, errorMessage, eventAccessToken, ordersApi, toDollars, type QuoteDto } from '@/api';
import type { CartLine } from '@/data/types';
import type { OrderTotals } from '@/store';

/**
 * API mode: price the cart with POST /orders/quote (fees, tax, promo and total come only from the server —
 * C3). Re-quotes when the lines or promo code change. Mock mode returns `quote: null` and never calls.
 */
export function useServerQuote(eventId: string | undefined, lines: CartLine[], promoCode?: string | null, opts: { debounceMs?: number } = {}) {
  const [quote, setQuote] = useState<QuoteDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const req = useRef(0);
  const linesKey = lines.map((l) => `${l.ticketTypeId}:${l.qty}`).join(',');

  useEffect(() => {
    if (!API_ENABLED || !eventId) return;
    if (!lines.length) {
      setQuote(null);
      setError(null);
      setLoading(false);
      return;
    }
    const n = ++req.current;
    setLoading(true);
    const timer = setTimeout(() => {
      ordersApi
        .quote({ eventId, lines: lines.map(({ ticketTypeId, qty }) => ({ ticketTypeId, qty })), promoCode: promoCode ?? undefined }, { token: eventAccessToken(eventId) })
        .then((q) => {
          if (n !== req.current) return;
          setQuote(q);
          setError(null);
        })
        .catch((e) => n === req.current && setError(errorMessage(e, 'Could not price your order')))
        .finally(() => n === req.current && setLoading(false));
    }, opts.debounceMs ?? 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, linesKey, promoCode, nonce]);

  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { quote, setQuote, loading, error, retry };
}

/** Quote → the totals shape the summary rows render (fees folded into `serviceFee`, tax kept separate). */
export function quoteTotals(q: QuoteDto): OrderTotals {
  return {
    quantity: q.quantity,
    subtotal: toDollars(q.subtotal),
    discountAmt: toDollars(q.discount),
    serviceFee: toDollars(q.serviceFee || q.platformFee + q.processingFee),
    customFees: q.customFees.map((f) => ({ id: f.feeId, name: f.name, amount: toDollars(f.amount) })),
    tax: toDollars(q.tax),
    total: toDollars(q.total),
  };
}

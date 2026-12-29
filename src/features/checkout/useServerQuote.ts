import { useCallback, useEffect, useRef, useState } from 'react';

import { API_ENABLED, errorMessage, eventAccessFor, ordersApi, toDollars, type QuoteDto } from '@/api';
import type { CartLine } from '@/data/types';
import type { OrderTotals } from '@/store';

/**
 * API mode: price the cart with POST /orders/quote (fees, tax, promo and total come only from the server —
 * C3). Re-quotes when the lines or promo code change. Mock mode returns `quote: null` and never calls.
 *
 * `quote` is only ever the quote for the CURRENT lines + promo: while a re-quote is in flight (quantity
 * changed) or after it failed, it is `null`, so screens show a loading / error state instead of a stale or
 * wrong price.
 */
export function useServerQuote(eventId: string | undefined, lines: CartLine[], promoCode?: string | null, opts: { debounceMs?: number } = {}) {
  const linesKey = lines.map((l) => `${l.ticketTypeId}:${l.qty}`).join(',');
  const inputKey = `${eventId ?? ''}|${linesKey}|${promoCode ?? ''}`;
  const [state, setState] = useState<{ key: string; quote: QuoteDto } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const req = useRef(0);

  useEffect(() => {
    if (!API_ENABLED || !eventId) return;
    const n = ++req.current;
    if (!lines.length) {
      setState(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const key = inputKey;
    const timer = setTimeout(() => {
      ordersApi
        .quote({ eventId, lines: lines.map(({ ticketTypeId, qty }) => ({ ticketTypeId, qty })), promoCode: promoCode ?? undefined }, eventAccessFor(eventId))
        .then((q) => {
          if (n !== req.current) return;
          setState({ key, quote: q });
          setError(null);
        })
        .catch((e) => {
          if (n !== req.current) return;
          setState(null);
          setError(errorMessage(e, 'Could not price your order'));
        })
        .finally(() => n === req.current && setLoading(false));
    }, opts.debounceMs ?? 0);
    return () => {
      clearTimeout(timer);
      // A request that never got sent (or whose screen is gone) must not leave the hook "loading" forever.
      if (n === req.current) req.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey, nonce]);

  /** Lets the caller install a quote it fetched itself (promo apply) for the given promo code. */
  const setQuote = useCallback(
    (q: QuoteDto, forPromo?: string | null) => setState({ key: `${eventId ?? ''}|${linesKey}|${forPromo ?? promoCode ?? ''}`, quote: q }),
    [eventId, linesKey, promoCode],
  );
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  const quote = state && state.key === inputKey ? state.quote : null;
  return { quote, setQuote, loading: loading || (!!lines.length && !quote && !error && API_ENABLED && !!eventId), error, retry };
}

/** Quote → the totals shape the summary rows render (fees folded into `serviceFee`, tax kept separate). */
export function quoteTotals(q: QuoteDto): OrderTotals {
  return {
    quantity: q.quantity,
    subtotal: toDollars(q.subtotal),
    discountAmt: toDollars(q.discount),
    // `serviceFee` is what the BUYER pays (buyer platform + processing fee). It is legitimately 0 when the organizer
    // absorbs the fees — never fall back to `platformFee + processingFee`, which are the organizer-side totals.
    serviceFee: toDollars(q.serviceFee ?? 0),
    customFees: q.customFees.map((f) => ({ id: f.feeId, name: f.name, amount: toDollars(f.amount) })),
    tax: toDollars(q.tax),
    total: toDollars(q.total),
  };
}

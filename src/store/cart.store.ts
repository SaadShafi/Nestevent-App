import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import type { Attachment, CartLine, DeliveryAddress, EventItem, PaymentMethod, TicketType } from '@/data/types';
import { zustandStorage } from '@/lib/storage';
import { feeLineLabel } from '@/lib/ticketing';

/** Answers to the organizer's checkout questions (Additional Information step). */
export type CheckoutAnswer = string | string[] | Attachment | undefined;
export type CheckoutAnswers = Record<string, CheckoutAnswer>;

/** Mock mode only — in API mode tax and every fee come from POST /orders/quote (C3). */
export const TAX_RATE = 0.0102; // matches "$2.55 tax on $250" in Figma

/**
 * C1 — API mode: the server takes cards only (Stripe PaymentSheet, which also offers Apple Pay / Google Pay).
 * No PayPal, no separate "Stripe" row, no per-method surcharge; the choice here only labels the sheet.
 */
export const CARD_PAYMENT_METHODS: PaymentMethod[] = [
  { id: 'pm_card', brand: 'visa', label: 'Debit/Credit Card', fee: 'Visa, Mastercard, Amex & more' },
  { id: 'pm_apple', brand: 'applepay', label: 'Apple Pay', fee: 'Choose it in the payment sheet' },
  { id: 'pm_google', brand: 'googlepay', label: 'Google Pay', fee: 'Choose it in the payment sheet' },
];

/** Card is the primary checkout method: preselected, listed first and reset to after every order. */
export const DEFAULT_PAYMENT_METHOD_ID = 'pm_card';

/**
 * Bank transfer is planned through a third-party payment service that the API does not support yet. Checkout
 * shows it as a secondary, disabled "Coming soon" option; flip `available` only once the server has a flow.
 */
export const BANK_TRANSFER_OPTION = {
  id: 'pm_bank',
  label: 'Bank transfer',
  note: 'Coming soon through our bank-transfer partner. Pay by card for now.',
  available: false,
} as const;

/** Mock-mode payment rows (Figma). Organizer screens reuse them for cards. */
export const PAYMENT_METHODS: PaymentMethod[] = [
  { id: 'pm_card', brand: 'mastercard', label: 'Debit/Credit Card', last4: '1121' },
  { id: 'pm_paypal', brand: 'paypal', label: 'PayPal', fee: 'No Fee' },
  { id: 'pm_stripe', brand: 'stripe', label: 'Stripe', fee: 'No Fee' },
  { id: 'pm_apple', brand: 'applepay', label: 'Apple Pay', fee: 'No Fee' },
  { id: 'pm_google', brand: 'googlepay', label: 'Google Pay', fee: 'No Fee' },
  { id: 'pm_mc', brand: 'mastercard', label: 'Mastercard', fee: 'Charge %10' },
];

type CartState = {
  eventId: string | null;
  lines: CartLine[];
  promoCode: string | null;
  promoDiscount: number; // fraction, e.g. 0.1
  addresses: DeliveryAddress[];
  selectedAddressId: string | null;
  paymentMethodId: string;
  answers: CheckoutAnswers;
  /** Event whose Terms of Service the guest accepted for the current order. */
  termsAcceptedFor: string | null;

  setEvent: (eventId: string) => void;
  setAnswers: (answers: CheckoutAnswers) => void;
  acceptTerms: (eventId: string) => void;
  setQty: (ticketTypeId: string, qty: number) => void;
  clear: () => void;
  applyPromo: (code: string) => boolean;
  addAddress: (a: DeliveryAddress) => void;
  updateAddress: (a: DeliveryAddress) => void;
  removeAddress: (id: string) => void;
  selectAddress: (id: string) => void;
  setPaymentMethod: (id: string) => void;
};

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      eventId: null,
      lines: [],
      promoCode: null,
      promoDiscount: 0,
      addresses: [],
      selectedAddressId: null,
      paymentMethodId: DEFAULT_PAYMENT_METHOD_ID,
      answers: {},
      termsAcceptedFor: null,

      setEvent: (eventId) => {
        if (get().eventId !== eventId) set({ eventId, lines: [], promoCode: null, promoDiscount: 0, answers: {}, termsAcceptedFor: null });
      },
      setAnswers: (answers) => set({ answers }),
      acceptTerms: (eventId) => set({ termsAcceptedFor: eventId }),
      setQty: (ticketTypeId, qty) =>
        set((s) => {
          const others = s.lines.filter((l) => l.ticketTypeId !== ticketTypeId);
          return { lines: qty > 0 ? [...others, { ticketTypeId, qty }] : others };
        }),
      clear: () =>
        set({ eventId: null, lines: [], promoCode: null, promoDiscount: 0, answers: {}, termsAcceptedFor: null, paymentMethodId: DEFAULT_PAYMENT_METHOD_ID }),
      applyPromo: (code) => {
        const c = code.trim().toUpperCase();
        if (c === 'NEST10') {
          set({ promoCode: c, promoDiscount: 0.1 });
          return true;
        }
        if (c === 'EARLY25') {
          set({ promoCode: c, promoDiscount: 0.25 });
          return true;
        }
        set({ promoCode: null, promoDiscount: 0 });
        return false;
      },
      addAddress: (a) =>
        set((s) => ({
          addresses: [...s.addresses.map((x) => (a.isDefault ? { ...x, isDefault: false } : x)), a],
          selectedAddressId: a.id,
        })),
      updateAddress: (a) =>
        set((s) => ({
          addresses: s.addresses.map((x) => (x.id === a.id ? a : a.isDefault ? { ...x, isDefault: false } : x)),
        })),
      removeAddress: (id) =>
        set((s) => ({
          addresses: s.addresses.filter((a) => a.id !== id),
          selectedAddressId: s.selectedAddressId === id ? null : s.selectedAddressId,
        })),
      selectAddress: (id) => set({ selectedAddressId: id }),
      setPaymentMethod: (id) => set({ paymentMethodId: id }),
    }),
    { name: 'nest.cart', storage: zustandStorage },
  ),
);

export function cartTotals(lines: CartLine[], priceOf: (ttId: string) => number, discount = 0) {
  const quantity = lines.reduce((n, l) => n + l.qty, 0);
  const subtotal = lines.reduce((n, l) => n + l.qty * priceOf(l.ticketTypeId), 0);
  const discountAmt = +(subtotal * discount).toFixed(2);
  const tax = +((subtotal - discountAmt) * TAX_RATE).toFixed(2);
  const total = +(subtotal - discountAmt + tax).toFixed(2);
  return { quantity, subtotal, discountAmt, tax, total };
}

/**
 * Nest service fee on paid tickets: 10% + $1.29 per ticket (free tickets carry no fee).
 * Mock mode / organizer previews only — guest checkout in API mode shows the server quote (C3).
 */
export const SERVICE_FEE_RATE = 0.1;
export const SERVICE_FEE_FIXED = 1.29;

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** Per-ticket service fee for a ticket price, before any absorb-fees decision. */
export function serviceFeeFor(price: number) {
  return price > 0 ? round2(price * SERVICE_FEE_RATE + SERVICE_FEE_FIXED) : 0;
}

/** Service fee the guest actually pays for one ticket (0 when the organizer absorbs fees). */
export function guestServiceFee(tt: TicketType) {
  return tt.options?.absorbFees ? 0 : serviceFeeFor(tt.price);
}

/** "What guests see" — ticket price plus the passed-on service fee. */
export function displayPrice(tt: TicketType) {
  return round2(tt.price + guestServiceFee(tt));
}

export type FeeLine = { id: string; name: string; amount: number };

export type OrderTotals = {
  quantity: number;
  subtotal: number;
  discountAmt: number;
  serviceFee: number;
  customFees: FeeLine[];
  tax: number;
  total: number;
};

/**
 * Mock mode only (API mode prices with POST /orders/quote — see `useServerQuote`).
 * Event-aware totals: ticket subtotal, promo discount, Nest service fee (skipped for absorb-fee tickets),
 * organizer custom fees (fixed per paid ticket / per paid order, or a percentage of the subtotal) and tax.
 */
export function orderTotals(event: Pick<EventItem, 'ticketTypes' | 'checkout'> | undefined, lines: CartLine[], discount = 0): OrderTotals {
  const types = new Map((event?.ticketTypes ?? []).map((t) => [t.id, t]));
  let quantity = 0;
  let subtotal = 0;
  let serviceFee = 0;
  lines.forEach((l) => {
    const tt = types.get(l.ticketTypeId);
    if (!tt) return;
    quantity += l.qty;
    subtotal += l.qty * tt.price;
    serviceFee += l.qty * guestServiceFee(tt);
  });
  subtotal = round2(subtotal);
  serviceFee = round2(serviceFee);
  const discountAmt = round2(subtotal * discount);

  const customFees: FeeLine[] = [];
  (event?.checkout?.customFees ?? []).forEach((f) => {
    if (f.enabled === false) return;
    // "Apply To": entire event, or only the selected ticket types.
    const scope = f.appliesTo?.length ? new Set(f.appliesTo) : null;
    let base = 0;
    let scopedPaidQty = 0;
    lines.forEach((l) => {
      const tt = types.get(l.ticketTypeId);
      if (!tt || (scope && !scope.has(tt.id))) return;
      base += l.qty * tt.price;
      if (tt.price > 0) scopedPaidQty += l.qty;
    });
    let amount = 0;
    if (f.type === 'percentage') amount = base * (1 - discount) * (f.amount / 100);
    else if (f.perTicket) amount = f.amount * scopedPaidQty;
    else amount = scopedPaidQty > 0 ? f.amount : 0;
    amount = round2(amount);
    if (amount > 0) customFees.push({ id: f.id, name: feeLineLabel(f), amount });
  });
  const customTotal = customFees.reduce((n, f) => n + f.amount, 0);

  const tax = round2((subtotal - discountAmt) * TAX_RATE);
  const total = round2(subtotal - discountAmt + serviceFee + customTotal + tax);
  return { quantity, subtotal, discountAmt, serviceFee, customFees, tax, total };
}

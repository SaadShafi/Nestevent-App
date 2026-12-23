/**
 * Stripe webhooks as the app sees them: the app creates the order (ordersApi.create → PaymentSheet data), Stripe calls
 * POST /payments/webhooks/stripe, and the app's `waitUntilPaid` / tickets / wallet APIs show the result.
 *
 * Needs a LOCAL backend started with fake Stripe + test webhook secrets (never the live server):
 *   STRIPE_API_BASE=http://127.0.0.1:12111 STRIPE_SECRET_KEY=sk_test_local STRIPE_PUBLISHABLE_KEY=pk_test_local \
 *   STRIPE_WEBHOOK_SECRET=whsec_local_platform_test STRIPE_CONNECT_WEBHOOK_SECRET=whsec_local_connect_test node dist/main.js
 * then: STRIPE_WEBHOOK_TEST_SECRET=whsec_local_platform_test STRIPE_CONNECT_WEBHOOK_TEST_SECRET=whsec_local_connect_test \
 *   API_TEST_URL=http://localhost:3100/api/v1 npm run test:api
 * Skipped otherwise.
 */
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';

import { eventsApi } from '@/api/services/events';
import { ordersApi, ticketsApi } from '@/api/services/orders';
import { metaApi } from '@/api/services/platform';
import type { EventDto } from '@/api/types';

import { start } from './fake-stripe.mjs';
import { GUEST, SEED_EVENT_SLUG, signIn } from './helpers';

const PLATFORM = process.env.STRIPE_WEBHOOK_TEST_SECRET;
const CONNECT = process.env.STRIPE_CONNECT_WEBHOOK_TEST_SECRET;
const BASE = (process.env.API_TEST_URL ?? 'http://localhost:3100/api/v1').replace(/\/$/, '');
const skip = !PLATFORM || !CONNECT ? 'set STRIPE_WEBHOOK_TEST_SECRET + STRIPE_CONNECT_WEBHOOK_TEST_SECRET (local backend with fake Stripe)' : false;

let srv: Server | undefined;
let event: EventDto;
const general = () => event.ticketTypes.find((t) => t.name === 'General')!;
/** A PaymentIntent client secret is `<pi id>_secret_<…>`. */
const intentOf = (clientSecret: string) => clientSecret.split('_secret_')[0];

function sign(payload: string, secret: string, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex')}`;
}
async function deliver(type: string, object: Record<string, unknown>, opts: { connect?: boolean; secret?: string; account?: string } = {}) {
  const payload = JSON.stringify({ id: `evt_app_${randomBytes(8).toString('hex')}`, object: 'event', type, created: Math.floor(Date.now() / 1000), livemode: false, account: opts.account, data: { object } });
  const res = await fetch(`${BASE}/payments/webhooks/${opts.connect ? 'stripe-connect' : 'stripe'}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': sign(payload, opts.secret ?? (opts.connect ? CONNECT! : PLATFORM!)) },
    body: payload,
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}
async function payableOrder(qty = 1) {
  const r = await ordersApi.create({ eventId: event.id, lines: [{ ticketTypeId: general().id, qty }] });
  assert.equal(r.requiresPayment, true);
  assert.ok(r.clientSecret && r.publishableKey, 'PaymentSheet data');
  return { order: r.order, pi: intentOf(r.clientSecret!), amount: r.order.total };
}

describe('Stripe webhooks → app', { skip }, () => {
  before(async () => {
    srv = (await start(12111)) as Server;
    await signIn(GUEST);
    const list = await eventsApi.list({ q: 'Midnight Garden', limit: 5 });
    event = await eventsApi.get(list.data.find((e) => e.slug === SEED_EVENT_SLUG)!.id);
    assert.equal((await metaApi.paymentsConfig()).enabled, true, 'local backend has Stripe keys');
  });
  after(() => srv?.close());

  test('both endpoints reject an unsigned / wrongly signed delivery (400 INVALID_SIGNATURE)', async () => {
    const res = await fetch(`${BASE}/payments/webhooks/stripe`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(res.status, 400);
    assert.equal((await deliver('payment_intent.succeeded', { id: 'pi_x' }, { secret: 'whsec_wrong' })).status, 400);
    assert.equal((await deliver('account.updated', { id: 'acct_x' }, { connect: true, secret: PLATFORM })).status, 400);
  });

  test('payment_intent.succeeded → waitUntilPaid resolves paid and the tickets appear in My Tickets', async () => {
    const { order, pi, amount } = await payableOrder(2);
    const before = (await ticketsApi.mine({ scope: 'all' })).data.length;
    const waiting = ordersApi.waitUntilPaid(order.id, { intervalMs: 300, timeoutMs: 15_000 });
    const ack = await deliver('payment_intent.succeeded', { id: pi, object: 'payment_intent', status: 'succeeded', amount, currency: 'usd', metadata: { type: 'order', orderId: order.id }, latest_charge: `ch_app_${randomBytes(5).toString('hex')}`, payment_method_types: ['card'] });
    assert.equal(ack.status, 200);
    assert.deepEqual(ack.body, { received: true });
    const paid = await waiting;
    assert.equal(paid.status, 'paid');
    const after = (await ticketsApi.mine({ scope: 'all' })).data.length;
    assert.equal(after - before, 2);
  });

  test('payment_intent.canceled → the order is no longer payable (checkout shows the failure, not success)', async () => {
    const { order, pi, amount } = await payableOrder(1);
    const ack = await deliver('payment_intent.canceled', { id: pi, object: 'payment_intent', status: 'canceled', amount, currency: 'usd', metadata: { type: 'order', orderId: order.id }, payment_method_types: ['card'] });
    assert.equal(ack.status, 200);
    const final = await ordersApi.waitUntilPaid(order.id, { intervalMs: 300, timeoutMs: 5_000 });
    assert.notEqual(final.status, 'paid');
    assert.notEqual(final.status, 'pending');
  });

  test('a re-delivered event is acknowledged as a duplicate and issues no extra tickets', async () => {
    const { order, pi, amount } = await payableOrder(1);
    const object = { id: pi, object: 'payment_intent', status: 'succeeded', amount, currency: 'usd', metadata: { type: 'order', orderId: order.id }, latest_charge: 'ch_dup', payment_method_types: ['card'] };
    const payload = JSON.stringify({ id: `evt_dup_${randomBytes(6).toString('hex')}`, object: 'event', type: 'payment_intent.succeeded', data: { object } });
    const send = () => fetch(`${BASE}/payments/webhooks/stripe`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': sign(payload, PLATFORM!) }, body: payload }).then((r) => r.json());
    assert.deepEqual(await send(), { received: true });
    assert.deepEqual(await send(), { received: true, duplicate: true });
    const o = await ordersApi.get(order.id);
    assert.equal(o.status, 'paid');
    assert.equal(o.ticketCount ?? 1, 1);
  });
});

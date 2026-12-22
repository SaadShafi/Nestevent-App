/**
 * Guest journeys on the seeded event: checkout quote and order (paid needs Stripe — checked against
 * GET /payments/config), the free guest-list ticket, waitlist (X17), review gate (X18), messaging the
 * organization owner (M1/M2/M3), notifications (C6/C8/M5) and social basics (follow, like, comments, S5).
 */
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { mapConversation, messagePreview, waitlistRemote } from '@/api/ext/guest';
import { eventsApi } from '@/api/services/events';
import { ordersApi, ticketsApi } from '@/api/services/orders';
import { organizationsApi } from '@/api/services/organizations';
import { metaApi } from '@/api/services/platform';
import { followsApi, messagingApi, notificationsApi, postsApi, reviewsApi, waitlistApi } from '@/api/services/social';
import { usersApi } from '@/api/services/users';
import type { EventDto } from '@/api/types';

import { GUEST, HOST, rejectsWith, SEED_EVENT_SLUG, signIn, unique } from './helpers';

let event: EventDto;
const typeNamed = (name: string) => event.ticketTypes.find((t) => t.name === name)!;

before(async () => {
  await signIn(GUEST);
  const list = await eventsApi.list({ q: 'Midnight Garden', limit: 5 });
  event = await eventsApi.get(list.data.find((e) => e.slug === SEED_EVENT_SLUG)!.id);
});

describe('checkout', () => {
  test('quote returns fee lines in cents and a total', async () => {
    const q = await ordersApi.quote({ eventId: event.id, lines: [{ ticketTypeId: typeNamed('General').id, qty: 2 }] });
    assert.equal(q.subtotal, typeNamed('General').price * 2);
    assert.ok(q.total >= q.subtotal);
    assert.ok(Array.isArray(q.feeLines));
    assert.equal(q.requiresPayment, true);
  });

  test('B1/K1: a paid order returns PaymentSheet data, or 503 PAYMENTS_UNAVAILABLE without Stripe', async () => {
    const cfg = await metaApi.paymentsConfig();
    const create = ordersApi.create({ eventId: event.id, lines: [{ ticketTypeId: typeNamed('General').id, qty: 1 }] });
    if (!cfg.enabled) return rejectsWith(create, 'PAYMENTS_UNAVAILABLE', 503);
    const r = await create;
    assert.ok(r.clientSecret && r.publishableKey);
    assert.ok('customer' in r && 'ephemeralKey' in r, 'K1 saved-card fields');
    await ordersApi.cancel(r.order.id);
  });

  test('the free guest-list ticket is issued without payment (or the eligibility rule is explained)', async () => {
    const gl = typeNamed('Guest List');
    const mine = (await ticketsApi.mine()).data.filter((t) => t.ticketTypeId === gl.id);
    if (mine.length) return; // max 1 per user — already claimed in an earlier run
    try {
      const r = await ordersApi.create({ eventId: event.id, lines: [{ ticketTypeId: gl.id, qty: 1 }] });
      assert.equal(r.requiresPayment, false);
      assert.equal(r.order.total, 0);
    } catch (e) {
      // The seeded guest list requires a complete public profile.
      assert.match((e as { code?: string }).code ?? '', /PROFILE|ELIGIB/);
    }
  });

  test('X17: waitlist/me reads as "not on the list" after leaving', async () => {
    if (await waitlistRemote.mine(event.id)) await waitlistApi.leave(event.id);
    // The server returns the old entry with status `left` (not null); the app treats that as not joined.
    assert.equal(await waitlistRemote.mine(event.id), null);
  });

  test('X18: the review gate explains why reviewing is closed', async () => {
    const gate = await reviewsApi.mine(event.id);
    assert.equal(gate.canReview, false);
    assert.ok(['event_not_ended', 'not_checked_in', 'event_cancelled'].includes(gate.reasonCode!));
  });
});

describe('messaging the organization (M1)', () => {
  test('a DM opens with the owner, sends text, and the preview is mapped', async () => {
    const org = await organizationsApi.get(event.organizationId);
    const conv = await messagingApi.open(org.ownerId);
    const text = `Hi from QA ${unique()}`;
    const msg = await messagingApi.send(conv.id, { text, clientId: unique('c') });
    assert.equal(msg.text, text);
    const list = await messagingApi.conversations();
    const row = list.data.find((c) => c.id === conv.id);
    assert.ok(row);
    assert.equal(row.lastMessage?.text, text);
    const mapped = mapConversation(row);
    assert.equal(mapped.lastMessage, text);
    assert.ok(mapped.participant?.name && mapped.participant.name !== 'Nest user', 'M2 participant.name');
    assert.equal(messagePreview({ attachmentKind: 'image' }), '📷 Photo');
  });

  test('M3: the owner sees one unread conversation and reading clears it', async () => {
    await signIn(HOST);
    const before = await messagingApi.unreadCount();
    assert.ok(before.unread >= 1);
    const conv = (await messagingApi.conversations()).data.find((c) => c.unread > 0)!;
    await messagingApi.markRead(conv.id);
    assert.ok((await messagingApi.unreadCount()).unread < before.unread);
    await signIn(GUEST);
  });
});

describe('notifications', () => {
  test('C8/M3: list carries pagination.unreadCount; read-all reports how many were marked', async () => {
    const list = await notificationsApi.list({ limit: 20 });
    assert.equal(typeof list.pagination.unreadCount, 'number');
    const r = await notificationsApi.readAll();
    assert.equal(r.ok, true);
    assert.equal(typeof r.marked, 'number');
    assert.equal((await notificationsApi.unreadCount()).unread, 0);
  });

  test('C6: every notification type lists its audience and data keys', async () => {
    const types = await metaApi.notificationTypes();
    const byType = new Map(types.map((t) => [t.type, t]));
    for (const t of ['ticket_confirmed', 'team_invite', 'order_received', 'followed_org_new_event', 'withdrawal_failed', 'deposit_refunded']) {
      assert.ok(byType.has(t), `${t} is documented`);
    }
    const invite = byType.get('team_invite')!;
    assert.ok([...invite.data, ...invite.optional].includes('inviteId'), 'team_invite carries inviteId (never the token)');
    assert.ok(!byType.has('order_paid'));
  });

  test('M5: preferences round-trip {pushEnabled, notificationPrefs}', async () => {
    const before = await notificationsApi.preferences();
    assert.equal(typeof before.pushEnabled, 'boolean');
    const after = await notificationsApi.updatePreferences({ pushEnabled: !before.pushEnabled });
    assert.equal(after.pushEnabled, !before.pushEnabled);
    await notificationsApi.updatePreferences({ pushEnabled: before.pushEnabled });
  });
});

describe('social', () => {
  test('follow the organization and see it in my followed organizations', async () => {
    await organizationsApi.follow(event.organizationId);
    const followed = await followsApi.organizations();
    assert.ok(followed.data.some((o) => o.id === event.organizationId));
    await organizationsApi.unfollow(event.organizationId);
  });

  test('S6: relationship has the full flag set', async () => {
    await signIn(HOST);
    const hostId = (await usersApi.me()).id;
    await signIn(GUEST);
    const rel = await followsApi.relationship(hostId);
    for (const k of ['following', 'requested', 'followedBy', 'blocked', 'blockedByMe', 'blockedBy']) assert.equal(typeof rel[k], 'boolean', k);
  });

  test('S5: a user’s attended events (or a typed privacy error)', async () => {
    const me = await usersApi.me();
    const r = await usersApi.events(me.id, 'upcoming');
    assert.ok(Array.isArray(r.data));
  });

  test('like, comment and save an organization post', async () => {
    const posts = await organizationsApi.posts(event.organizationId);
    if (!posts.data.length) return;
    const p = posts.data[0];
    await postsApi.like(p.id);
    const c = await postsApi.comment(p.id, `Nice ${unique()}`);
    assert.equal(c.postId, p.id);
    await postsApi.deleteComment(c.id);
    await postsApi.unlike(p.id);
  });
});

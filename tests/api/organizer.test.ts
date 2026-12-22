/**
 * Host journeys against the seeded "Night Bloom" organization and "Midnight Garden" event, plus the guest side
 * of each: complimentary ticket → transfer (T2) → scan (D2) → undo, cash door sale → history (X5), offline
 * roster (D1), tracking links (P3), promo codes (X2), team invites in the app (O4/O5), organization posts (S1/S2),
 * dashboard / analytics comparison and CSV (X6), boosts summary (P6) and the event lifecycle.
 */
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { mapEvent } from '@/api/mappers';
import { checkOffline, loadOfflineRoster, prepareOffline, qrSignature, scanOffline, syncOffline } from '@/api/offlineScan';
import { eventsApi } from '@/api/services/events';
import { hostOrdersApi, ticketsApi } from '@/api/services/orders';
import { marketingApi, organizationsApi, teamApi } from '@/api/services/organizations';
import { doorSalesApi, scanningApi } from '@/api/services/scanning';
import { postsApi } from '@/api/services/social';
import { usersApi } from '@/api/services/users';
import { openPromoterLink, trackingRefFor } from '@/api/sync';
import type { EventDto, OrganizationDto, TicketDto } from '@/api/types';

import { GUEST, HOST, rejectsWith, SEED_EVENT_SLUG, signIn, unique } from './helpers';

let org: OrganizationDto;
let event: EventDto;
let general: EventDto['ticketTypes'][number];

before(async () => {
  await signIn(HOST);
  const mine = await organizationsApi.mine();
  const nb = mine.find((o) => o.slug === 'night-bloom');
  assert.ok(nb, 'seeded organization — run the backend seed first');
  org = nb;
  const list = await eventsApi.ofOrganization(org.id, { limit: 50 });
  const e = list.data.find((x) => x.slug === SEED_EVENT_SLUG);
  assert.ok(e, 'seeded event');
  event = await eventsApi.get(e.id);
  general = event.ticketTypes.find((t) => t.name === 'General')!;
  assert.ok(general);
});

describe('organization (owner)', () => {
  test('O5: my membership is returned on GET /organizations/me', () => {
    assert.equal(org.myMembership?.role, 'owner');
    assert.equal(org.stats?.revenue != null, true, 'O2: revenue is shown to the owner');
  });

  test('X6: dashboard compares the last 30 days with the 30 before', async () => {
    const d = await organizationsApi.dashboard(org.id);
    assert.ok(d.last30Days && d.previous30Days && d.change);
    assert.ok(['number', 'object'].includes(typeof d.change.revenue), 'change is number or null');
  });

  test('X6: org and event analytics include the previous-period comparison', async () => {
    const [a, ea] = await Promise.all([organizationsApi.analytics(org.id), eventsApi.analytics(event.id)]);
    for (const x of [a, ea]) {
      assert.ok(x.comparison.previousRange.from && x.comparison.previousRange.to);
      assert.equal(typeof x.comparison.previous.revenue, 'number');
    }
  });

  test('analytics CSV export is plain text with a header row', async () => {
    const csv = await organizationsApi.analyticsCsv(org.id, { granularity: 'day' });
    const [header] = csv.split('\n');
    assert.match(header, /date/i);
    assert.ok(header.includes(','));
  });

  test('P6: boosts list carries performance and the org summary has totals', async () => {
    const [list, summary] = await Promise.all([marketingApi.boosts(org.id), marketingApi.boostsSummary(org.id)]);
    for (const b of list.data) assert.equal(typeof b.performance?.impressions, 'number');
    assert.equal(typeof summary.total, 'number');
    assert.equal(typeof summary.performance.clicks, 'number');
  });
});

describe('ticket lifecycle: complimentary → transfer → scan', () => {
  let guestId = '';
  let ticket: TicketDto;

  test('host issues a complimentary General ticket to the guest', async () => {
    await signIn(GUEST);
    guestId = (await usersApi.me()).id;
    await signIn(HOST);
    const order = await hostOrdersApi.complimentary(event.id, { ticketTypeId: general.id, qty: 1, email: GUEST });
    assert.equal(order.source, 'complimentary');
    assert.equal(order.status, 'paid');
  });

  test('T1: the guest sees it with typed validity and a NEST2 QR', async () => {
    await signIn(GUEST);
    const mine = await ticketsApi.mine();
    const t = mine.data.filter((x) => x.eventId === event.id && x.ticketTypeId === general.id && x.status === 'valid').at(-1);
    assert.ok(t, 'ticket delivered');
    assert.match(t.qrPayload, /^NEST2\|/);
    assert.ok(['upcoming', 'valid', 'expired'].includes(t.validity!.display!));
    ticket = t;
  });

  test('T2: transfer returns the recipient (not a ticket) and the new owner gets it', async () => {
    const r = await ticketsApi.transfer(ticket.id, { email: HOST });
    assert.equal(r.ok, true);
    assert.equal(r.ticketId, ticket.id);
    assert.ok(r.recipient.name);
    await signIn(HOST);
    const host = await ticketsApi.get(ticket.id);
    assert.notEqual(host.ownerId, guestId);
    assert.notEqual(host.qrPayload, ticket.qrPayload, 'a new code is issued to the new owner');
    // The previous owner's QR stops working.
    assert.equal((await scanningApi.scan(event.id, ticket.qrPayload)).result, 'invalid');
    ticket = host;
  });

  test('D2: scan → valid, rescan → already_used, stats add up, undo restores', async () => {
    const before = await scanningApi.stats(event.id);
    assert.equal(before.total, before.scanned + before.remaining);
    const first = await scanningApi.scan(event.id, ticket.qrPayload);
    assert.equal(first.result, 'valid');
    assert.ok(first.holder?.name, 'D3 holder');
    const again = await scanningApi.scan(event.id, ticket.qrPayload);
    assert.equal(again.result, 'already_used');
    const after = await scanningApi.stats(event.id);
    assert.equal(after.scanned, before.scanned + 1);
    await scanningApi.undo(event.id, ticket.id);
    assert.equal((await scanningApi.stats(event.id)).scanned, before.scanned);
  });

  test('a forged QR is rejected', async () => {
    const r = await scanningApi.scan(event.id, `NEST2|${ticket.id}|${event.id}|AAAA|forged-signature-xx`);
    assert.notEqual(r.result, 'valid');
  });
});

describe('door', () => {
  test('X5: a cash door sale shows up in the door-sales history', async () => {
    await signIn(HOST);
    if (!event.doorSales?.enabled || !event.doorSales.ticketTypeIds.includes(general.id)) {
      await eventsApi.update(event.id, { doorSales: { enabled: true, ticketTypeIds: [general.id], tender: 'both' }, version: event.version });
      event = await eventsApi.get(event.id);
    }
    const lines = [{ ticketTypeId: general.id, qty: 1 }];
    const q = await doorSalesApi.quote(event.id, lines);
    const buyer = `Door ${unique()}`;
    const sale = await doorSalesApi.sell(event.id, { lines, tender: 'cash', amountCollected: q.total, buyer: { name: buyer } });
    assert.equal(sale.tickets.length, 1);
    const history = await doorSalesApi.list(event.id, { tender: 'cash' });
    const row = history.data.find((r) => r.id === sale.order.id);
    assert.ok(row, 'sale listed');
    assert.equal(row.amountCollected, q.total);
  });

  test('D1/EVT-09: offline roster → offline scan (signature + codeHash) → sync', async () => {
    // A fresh complimentary ticket for the host so there is a known-valid, unscanned QR.
    await hostOrdersApi.complimentary(event.id, { ticketTypeId: general.id, qty: 1, email: HOST });
    const fresh = (await ticketsApi.mine()).data.filter((t) => t.eventId === event.id && t.status === 'valid').at(-1)!;

    const roster = await prepareOffline(event.id, 'API test scanner');
    assert.ok(roster.qrKey, 'per-event QR key inside the decrypted roster');
    assert.ok(roster.tickets.some((t) => t.id === fresh.id && /^[0-9a-f]{64}$/.test(t.codeHash)));
    assert.equal((await loadOfflineRoster(event.id))?.tickets.length, roster.tickets.length);

    // Tampering is caught without the network.
    const [, tid, eid, code, sig] = fresh.qrPayload.split('|');
    assert.equal(qrSignature(roster.qrKey!, tid, eid, code), sig, 'client signature matches the server');
    assert.equal(checkOffline(roster, `NEST2|${tid}|${eid}|${code}|${'A'.repeat(22)}`).result, 'invalid');
    assert.equal(checkOffline(roster, `NEST2|${tid}|${'f'.repeat(24)}|${code}|${sig}`).result, 'invalid', 'wrong event');
    assert.equal(checkOffline(roster, `NEST|${tid}|${eid}|WRONGCODE`).result, 'invalid', 'code must match codeHash');

    assert.equal((await scanOffline(event.id, fresh.qrPayload)).result, 'valid');
    assert.equal((await scanOffline(event.id, fresh.qrPayload)).result, 'already_used');
    const synced = await syncOffline(event.id);
    assert.equal(synced.accepted, 1);
    assert.equal((await ticketsApi.get(fresh.id)).status, 'used', 'server admitted the offline scan');
  });
});

describe('marketing', () => {
  test('P3: tracking link create → edit (PATCH) → delete', async () => {
    const campaign = unique('ig');
    const link = await marketingApi.createTrackingLink(org.id, { eventId: event.id, campaign, channel: 'instagram' });
    assert.equal(link.channel, 'instagram');
    assert.ok('lastActivityAt' in link);
    const edited = await marketingApi.updateTrackingLink(link.id, { campaign: `${campaign}x`, channel: 'tiktok', label: 'Story' });
    assert.equal(edited.channel, 'tiktok');
    assert.equal(edited.label, 'Story');
    const perf = await marketingApi.trackingLink(link.id, '7d');
    assert.ok(Array.isArray((perf as { clicksByDay?: unknown[] }).clicksByDay));
    await marketingApi.deleteTrackingLink(link.id);
  });

  test('promoter link: /e/:slug?ref= records the click and the ref is sent with the RSVP (trackingRef)', async () => {
    const link = await marketingApi.createTrackingLink(org.id, { eventId: event.id, campaign: unique('promo'), channel: 'influencer' });
    try {
      const eventId = await openPromoterLink(event.slug, link.ref);
      assert.equal(eventId, event.id);
      assert.equal(trackingRefFor(event.id), link.ref, 'ref kept for the order / RSVP');
      const perf = (await marketingApi.trackingLink(link.id, '7d')) as { clicks?: number; stats?: { clicks?: number } };
      assert.ok((perf.clicks ?? perf.stats?.clicks ?? 0) >= 1, 'click recorded');
      await assert.rejects(openPromoterLink('no-such-event-slug-xyz', link.ref));
    } finally {
      await marketingApi.deleteTrackingLink(link.id).catch(() => undefined);
    }
  });

  test('X2: promo codes are 4–20 characters; P1 stats are typed', async () => {
    await rejectsWith(marketingApi.createPromo(org.id, { code: 'AB1', discountType: 'percentage', value: 10, eventId: event.id }), 'VALIDATION_ERROR', 400);
    const code = unique('P').toUpperCase().slice(0, 12);
    const promo = await marketingApi.createPromo(org.id, { code, discountType: 'percentage', value: 10, eventId: event.id });
    assert.equal(promo.code, code);
    assert.equal(typeof promo.stats?.uses, 'number');
    await marketingApi.deletePromo(promo.id);
  });
});

describe('team invites in the app (O4)', () => {
  test('host invites the guest; the guest declines, then accepts a second invite', async () => {
    await signIn(HOST);
    // Leftovers from an interrupted run.
    for (const m of (await teamApi.members(org.id)).filter((x) => x.email === GUEST)) {
      await (m.kind === 'invite' ? teamApi.revokeInvite(org.id, m.id) : teamApi.remove(org.id, m.id));
    }
    await teamApi.invite(org.id, { email: GUEST, name: 'Guest', role: 'door_manager', eventIds: [event.id] });

    await signIn(GUEST);
    let invites = await usersApi.teamInvites();
    let inv = invites.find((i) => i.organizationId === org.id);
    assert.ok(inv, 'invite listed for the guest');
    assert.equal(inv.role, 'door_manager');
    const declined = await usersApi.declineTeamInvite(inv.id);
    assert.equal(declined.status, 'declined');

    await signIn(HOST);
    await teamApi.invite(org.id, { email: GUEST, name: 'Guest', role: 'door_manager', eventIds: [event.id] });
    await signIn(GUEST);
    invites = await usersApi.teamInvites();
    inv = invites.find((i) => i.organizationId === org.id)!;
    const accepted = await usersApi.acceptTeamInvite(inv.id);
    assert.equal(accepted.organizationId, org.id);
    const guestOrgs = await organizationsApi.mine();
    assert.equal(guestOrgs.find((o) => o.id === org.id)?.myMembership?.role, 'door_manager');
    // O5: Door Managers can't open the host dashboard.
    await assert.rejects(organizationsApi.dashboard(org.id));

    await signIn(HOST);
    const member = (await teamApi.members(org.id)).find((m) => m.email === GUEST && m.kind === 'member');
    assert.ok(member);
    await teamApi.remove(org.id, member.id);
  });
});

describe('organization posts (S1/S2)', () => {
  test('the owner posts as the organization; it is public and listed on the org page', async () => {
    await signIn(HOST);
    const post = await postsApi.create({ organizationId: org.id, caption: `From the org ${unique()}`, media: [{ url: event.cover ?? 'https://picsum.photos/seed/x/600', type: 'image' }] });
    assert.equal(post.author.kind, 'organization');
    assert.equal(post.visibility, 'public');
    const list = await organizationsApi.posts(org.id);
    assert.ok(list.data.some((p) => p.id === post.id));
    const edited = await postsApi.update(post.id, { caption: 'Edited caption' });
    assert.ok(edited.editedAt, 'S4 editedAt');
    await postsApi.remove(post.id);
  });
});

describe('event lifecycle', () => {
  test('create draft → publish → cancel; mapper keeps server status', async () => {
    await signIn(HOST);
    const start = new Date(Date.now() + 14 * 86_400_000);
    const draft = await eventsApi.create({
      organizationId: org.id,
      title: `QA event ${unique()}`,
      category: event.category,
      startAt: start.toISOString(),
      endAt: new Date(start.getTime() + 4 * 3_600_000).toISOString(),
      timezone: 'America/New_York',
      venueName: 'QA Hall',
      location: { address: '1 Test St', city: 'New York', country: 'US', lat: 40.71, lng: -74 },
      attendance: 'rsvp',
      description: 'Automated test event',
      cover: event.cover,
    });
    assert.equal(draft.status, 'draft');
    const published = await eventsApi.publish(draft.id);
    assert.ok(['published', 'pending_review'].includes(published.status));
    const cancelled = await eventsApi.cancel(draft.id, { confirm: true, reason: 'QA cleanup' });
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(mapEvent(cancelled).serverStatus, 'cancelled');
    assert.equal(mapEvent(cancelled).status, 'past');
  });
});

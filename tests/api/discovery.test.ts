/**
 * Discovery and event pages: signed-out feed (X15), typed search (H1/H2), distance rules (H3), Tonight,
 * categories, organization pages (E4/E5/S2) and the event mapper on real data (C2/E1/E3).
 */
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { mapEvent, mapOrganization } from '@/api/mappers';
import { eventsApi } from '@/api/services/events';
import { organizationsApi } from '@/api/services/organizations';
import { discoveryApi, taxonomyApi } from '@/api/services/platform';
import { saveTokens } from '@/api/session';
import type { EventDto } from '@/api/types';

import { GUEST, rejectsWith, SEED_EVENT_SLUG, signIn } from './helpers';

let seedEvent: EventDto;

before(async () => {
  await saveTokens(null);
  const list = await eventsApi.list({ q: 'Midnight Garden', limit: 5 });
  const hit = list.data.find((e) => e.slug === SEED_EVENT_SLUG);
  assert.ok(hit, 'seeded event is listed — run the backend seed first');
  seedEvent = hit;
});

describe('signed out', () => {
  test('X15: the discovery feed works without a token', async () => {
    const feed = await discoveryApi.feed({ limit: 10 });
    assert.ok(Array.isArray(feed.data));
    assert.ok('nextCursor' in feed.pagination);
    assert.ok(feed.data.some((e) => e.id === seedEvent.id), 'seeded event is in the public feed');
  });

  test('H1: typed search for events, organizations and users', async () => {
    const [events, orgs, users] = await Promise.all([
      discoveryApi.searchEvents({ q: 'midnight' }),
      discoveryApi.searchOrganizations({ q: 'night bloom' }),
      discoveryApi.searchUsers({ q: 'host' }),
    ]);
    assert.ok(events.data.some((e) => e.id === seedEvent.id));
    assert.ok(orgs.data.some((o) => o.slug === 'night-bloom'));
    assert.equal(typeof users.pagination.total, 'number');
  });

  test('H3: a minimum distance needs a location and must be below the radius', async () => {
    await rejectsWith(eventsApi.list({ radiusMinKm: 5, radiusKm: 50 }), 'LOCATION_REQUIRED', 400);
    await rejectsWith(eventsApi.list({ lat: 40.7, lng: -74, radiusMinKm: 50, radiusKm: 10 }), 'INVALID_DISTANCE_RANGE', 400);
    const ring = await eventsApi.list({ lat: 40.7128, lng: -74.006, radiusMinKm: 0, radiusKm: 25 });
    assert.ok(ring.data.some((e) => e.id === seedEvent.id), 'NYC event is within 25 km of NYC');
    const far = await eventsApi.list({ lat: 40.7128, lng: -74.006, radiusMinKm: 30, radiusKm: 100 });
    assert.ok(!far.data.some((e) => e.id === seedEvent.id), 'excluded by the minimum distance');
  });

  test('Tonight: with and without a location', async () => {
    const ok = await discoveryApi.tonight({ page: 1, limit: 5 });
    assert.ok(Array.isArray(ok.data));
    const both = await discoveryApi.tonight({ lat: 40.7, lng: -74 });
    assert.ok(Array.isArray(both.data));
  });

  test('H4: category counts and taxonomy keys agree', async () => {
    const [counts, taxonomy] = await Promise.all([eventsApi.categories(), taxonomyApi.list('event_category')]);
    const keys = new Set(taxonomy.map((t) => t.key));
    for (const c of counts as { key: string; label: string; count: number }[]) assert.ok(keys.has(c.key), `${c.key} is a taxonomy key`);
  });

  test('E4/E5: organization page — top list, share link, past events', async () => {
    const top = await organizationsApi.top(5);
    assert.ok(Array.isArray(top));
    const org = await organizationsApi.get(seedEvent.organizationId);
    assert.ok('shareUrl' in org, 'E5 shareUrl present (null without a web origin)');
    const mapped = mapOrganization(org);
    assert.equal(mapped.shareUrl ?? null, org.shareUrl ?? null);
    const past = await eventsApi.list({ organizationId: org.id, scope: 'past' });
    assert.ok(past.data.every((e) => new Date(e.endAt).getTime() < Date.now() || e.status === 'completed'));
  });

  test('S2: organization posts list is public', async () => {
    const posts = await organizationsApi.posts(seedEvent.organizationId);
    assert.ok(Array.isArray(posts.data));
    for (const p of posts.data) assert.equal(p.author.kind, 'organization');
  });
});

describe('event page as a guest', () => {
  before(() => signIn(GUEST));

  test('C2/E1/E3: detail carries stats.views, attendee avatars, guest-list counts and viewer', async () => {
    const e = await eventsApi.get(seedEvent.id);
    assert.equal(typeof e.stats?.views, 'number');
    assert.ok(!('pageViews' in (e.stats ?? {})), 'pageViews is gone');
    assert.ok(Array.isArray(e.stats?.attendeeAvatars));
    assert.equal(typeof e.viewer?.favorited, 'boolean');
    assert.ok(e.guestList && 'remaining' in e.guestList);
    const m = mapEvent(e);
    assert.ok(m.attendeeAvatars.every((a) => typeof a === 'string'), 'avatars mapped to URIs');
    assert.equal(m.stats?.pageVisits, e.stats?.views);
    assert.equal(m.viewer?.favorited, e.viewer?.favorited);
    assert.equal(m.guestListRemaining, e.guestList?.remaining);
  });

  test('E3: favoriting flips viewer.favorited', async () => {
    await eventsApi.favorite(seedEvent.id);
    assert.equal((await eventsApi.get(seedEvent.id)).viewer?.favorited, true);
    await eventsApi.unfavorite(seedEvent.id);
    assert.equal((await eventsApi.get(seedEvent.id)).viewer?.favorited, false);
  });

  test('E2: attendees list (or hidden count)', async () => {
    const r = await eventsApi.attendees(seedEvent.id);
    assert.ok(Array.isArray(r.data) || (r.data as unknown as { visible: boolean }).visible === false);
  });

  test('record a view (source enum)', async () => {
    await eventsApi.recordView(seedEvent.id, 'search');
  });
});

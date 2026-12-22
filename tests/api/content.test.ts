/**
 * Admin-managed pages the app shows: Terms, Privacy, FAQ and the walkthrough (GET /content/:kind, public),
 * and the mapping the Terms / Privacy / FAQ / Walkthrough screens use (`contentSections`).
 */
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';

import { isApiError } from '@/api/errors';
import { contentApi } from '@/api/services/platform';
import { saveTokens } from '@/api/session';
import type { ContentDto, ContentKind } from '@/api/types';
import { contentSections } from '@/features/settings/useServerContent';

before(async () => {
  await saveTokens(null); // public routes: no token
});

/** A published page, or null when the admin hasn't published one yet (404 CONTENT_NOT_PUBLISHED). */
async function published(kind: ContentKind): Promise<ContentDto | null> {
  try {
    return await contentApi.get(kind);
  } catch (e) {
    if (isApiError(e) && e.status === 404) {
      assert.equal(e.code, 'CONTENT_NOT_PUBLISHED');
      return null;
    }
    throw e;
  }
}

describe('content pages', () => {
  for (const kind of ['terms', 'privacy', 'faq', 'walkthrough'] as const) {
    test(`${kind}: published page maps to non-empty sections (or 404 CONTENT_NOT_PUBLISHED)`, async () => {
      const c = await published(kind);
      if (!c) return;
      assert.equal(c.kind, kind);
      assert.equal(typeof c.version, 'number');
      const sections = contentSections(c);
      assert.ok(sections.length > 0, `${kind} has content`);
      for (const s of sections) assert.ok(s.heading || s.body, 'no blank sections');
      if (kind === 'faq') assert.ok(sections.every((s) => s.heading && s.body), 'FAQ items have question + answer');
    });
  }

  test('terms: a published version can be fetched by number (the version a user accepted)', async () => {
    const c = await published('terms');
    if (!c) return;
    const v = await contentApi.version('terms', c.version);
    assert.equal(v.version, c.version);
  });

  test('contentSections: items win over body; body-only pages become one section', () => {
    const base = { kind: 'faq', version: 1, title: 'FAQ', publishedAt: new Date().toISOString() } as ContentDto;
    assert.deepEqual(contentSections({ ...base, items: [{ question: 'Q?', answer: 'A.' }], body: 'ignored' }), [{ heading: 'Q?', body: 'A.' }]);
    assert.deepEqual(contentSections({ ...base, kind: 'privacy', body: 'Text' }), [{ heading: '', body: 'Text' }]);
    assert.deepEqual(contentSections({ ...base, items: [{}] }), []);
  });
});

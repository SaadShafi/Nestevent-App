import { useEffect, useState } from 'react';

import { API_ENABLED, contentApi, type ContentDto, type ContentKind } from '@/api';

export type ContentSection = { heading: string; body: string };
export type ContentStatus = 'mock' | 'loading' | 'ready' | 'unavailable';

/** Items (FAQ question/answer, walkthrough title/body) or the single body → heading/body sections. */
export function contentSections(c: ContentDto): ContentSection[] {
  const items = (c.items ?? [])
    .map((i) => ({ heading: i.question ?? i.title ?? '', body: i.answer ?? i.body ?? '' }))
    .filter((i) => i.heading || i.body);
  if (items.length) return items;
  return c.body ? [{ heading: '', body: c.body }] : [];
}

/**
 * Published Terms / Privacy / FAQ from GET /content/:kind (public). Mock mode → status `mock` (screens use
 * their bundled copy). 404 CONTENT_NOT_PUBLISHED or a network error → `unavailable`, never placeholder text.
 */
export function useServerContent(kind: ContentKind) {
  const [state, setState] = useState<{ status: ContentStatus; content?: ContentDto; sections?: ContentSection[] }>({
    status: API_ENABLED ? 'loading' : 'mock',
  });
  useEffect(() => {
    if (!API_ENABLED) return;
    let live = true;
    contentApi
      .get(kind)
      .then((c) => live && setState({ status: 'ready', content: c, sections: contentSections(c) }))
      .catch(() => live && setState({ status: 'unavailable' }));
    return () => {
      live = false;
    };
  }, [kind]);
  return state;
}

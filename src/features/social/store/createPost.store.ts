import { create } from 'zustand';

import type { MediaKind } from '@/data/types';

export type CreatePostMode = 'post' | 'verified';

/** A picked / captured media item. */
export type DraftMedia = { uri: string; kind: MediaKind };

export type CreatePostDraft = {
  media: string[];
  /** Kind of each media uri; uris missing here are images. */
  kinds: Record<string, MediaKind>;
  caption: string;
  location: string;
  isPublic: boolean;
  eventId: string | null;
  /** Organization the post is published under (organizers only); null = post as yourself. */
  organizationId: string | null;
  mode: CreatePostMode;
  /** Set while the details form edits an existing post instead of creating one. */
  editingId: string | null;
};

type CreatePostState = CreatePostDraft & {
  set: (patch: Partial<CreatePostDraft>) => void;
  /** Replace the media selection. */
  setMedia: (items: DraftMedia[]) => void;
  addMedia: (items: DraftMedia[]) => void;
  removeMedia: (uri: string) => void;
  reset: (patch?: Partial<CreatePostDraft>) => void;
};

const EMPTY: CreatePostDraft = {
  media: [],
  kinds: {},
  caption: '',
  location: '',
  isPublic: true,
  eventId: null,
  organizationId: null,
  mode: 'post',
  editingId: null,
};

const kindsOf = (items: DraftMedia[]) => Object.fromEntries(items.map((m) => [m.uri, m.kind])) as Record<string, MediaKind>;

/** Media kinds parallel to `media` (for Post.mediaKinds). */
export function draftMediaKinds(draft: Pick<CreatePostDraft, 'media' | 'kinds'>): MediaKind[] {
  return draft.media.map((uri) => draft.kinds[uri] ?? 'image');
}

/** In-memory (not persisted) draft shared by the Create Post flow screens. */
export const useCreatePostStore = create<CreatePostState>()((set) => ({
  ...EMPTY,
  set: (patch) => set(patch),
  setMedia: (items) => set((s) => ({ media: items.map((m) => m.uri), kinds: { ...s.kinds, ...kindsOf(items) } })),
  addMedia: (items) =>
    set((s) => ({
      media: [...s.media, ...items.map((m) => m.uri).filter((u) => !s.media.includes(u))],
      kinds: { ...s.kinds, ...kindsOf(items) },
    })),
  removeMedia: (uri) => set((s) => ({ media: s.media.filter((m) => m !== uri) })),
  reset: (patch) => set({ ...EMPTY, ...patch }),
}));

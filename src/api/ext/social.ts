/**
 * Social / profile / reviews extras on top of `src/api/services/social.ts`: DTO → app-model mappers, typed
 * relationship + taxonomy helpers and the local-file → upload descriptor used by post / avatar / cover uploads.
 */
import type { Comment, MediaKind, Post, Review, User } from '@/data/types';

import { api } from '../client';
import { ownId } from '../mappers';
import { mediaApi } from '../services/platform';
import { usersApi } from '../services/users';
import type { CommentDto, PostDto, PublicUserDto, ReviewDto, ReviewSummaryDto } from '../types';

// ---------- Mappers ----------

/** Minimal `User` for a post / comment author (`{ id, name, avatar, verified }`). */
export function mapPostAuthor(a: PostDto['author']): User {
  const [first, ...rest] = (a.name ?? '').trim().split(/\s+/);
  return {
    id: ownId(a.id),
    firstName: first ?? '',
    lastName: rest.join(' '),
    displayName: a.name ?? '',
    email: '',
    phone: '',
    avatar: a.avatar ?? '',
    bio: '',
    location: '',
    role: 'guest',
    verified: a.verified,
    posts: 0,
    followers: 0,
    following: 0,
    socials: {},
    interests: [],
  };
}

export function mapPost(p: PostDto): Post {
  const isOrg = p.author.kind === 'organization';
  return {
    id: p.id,
    authorId: ownId(p.author.id),
    organizationId: isOrg ? (p.organizationId ?? p.author.id) : undefined,
    media: p.media.map((m) => m.url),
    mediaKinds: p.media.map((m) => m.type as MediaKind),
    eventId: p.eventId ?? undefined,
    caption: p.caption ?? '',
    location: p.location || undefined,
    isPublic: p.visibility !== 'followers',
    likes: p.stats?.likes ?? 0,
    comments: p.stats?.comments ?? 0,
    shares: p.stats?.shares ?? 0,
    saves: p.stats?.saves ?? 0,
    createdAt: p.createdAt,
    likedByMe: !!p.viewer?.liked,
    savedByMe: !!p.viewer?.saved,
    // S4: the server sets `editedAt` on caption edits.
    editedAt: p.editedAt ?? undefined,
    shareUrl: p.shareUrl ?? undefined,
  };
}

export function mapComment(c: CommentDto): Comment {
  return {
    id: c.id,
    postId: c.postId,
    authorId: ownId(c.author.id),
    text: c.text,
    likes: c.likes ?? 0,
    likedByMe: !!c.liked,
    createdAt: c.createdAt,
  };
}

/** A review without an author id/name is shown as "Anonymous User". */
export function mapReview(r: ReviewDto, mine = false): Review {
  const authorId = mine ? 'me' : r.author?.id ? ownId(r.author.id) : '';
  return {
    id: r.id,
    eventId: r.eventId,
    authorId,
    rating: r.rating,
    text: r.text ?? '',
    // T5: `anonymous` is explicit; `author` is null for others' anonymous reviews.
    anonymous: r.anonymous ?? (!mine && !r.author?.id && !r.author?.name),
    createdAt: r.updatedAt ?? r.createdAt,
  };
}

/** Review author as a minimal `User` (for the cache). */
export function reviewAuthor(r: ReviewDto): User | null {
  if (!r.author?.id) return null;
  return mapPostAuthor({ id: r.author.id, name: r.author.name ?? '', avatar: r.author.avatar, verified: false });
}

export type ReviewSummary = { avg: number; count: number; distribution: Record<number, number> };
export function mapReviewSummary(s: ReviewSummaryDto): ReviewSummary {
  const distribution: Record<number, number> = {};
  for (const [k, v] of Object.entries(s.distribution ?? {})) distribution[Number(k)] = v;
  return { avg: s.avg ?? 0, count: s.count ?? 0, distribution };
}

// ---------- Relationship ----------

export type Relationship = { following: boolean; requested: boolean; followedBy: boolean; blocked: boolean };

/** GET /users/:id/relationship — the guide documents `followRequested`; the DTO type says `requested`. Accept both. */
export async function fetchRelationship(userId: string): Promise<Relationship> {
  const r = await api.get<Record<string, boolean | undefined>>(`/users/${userId}/relationship`);
  return { following: !!r.following, requested: !!(r.followRequested ?? r.requested), followedBy: !!r.followedBy, blocked: !!r.blocked };
}

export function relationshipOf(u: PublicUserDto): Relationship | null {
  const r = u.relationship as (PublicUserDto['relationship'] & { followRequested?: boolean }) | undefined;
  if (!r || !Object.keys(r).length) return null;
  return { following: !!r.following, requested: !!(r.followRequested ?? r.requested), followedBy: !!r.followedBy, blocked: !!r.blocked };
}

// ---------- Uploads ----------

const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
  heif: 'image/heif',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
};

export const isRemoteUri = (uri: string) => /^https?:\/\//i.test(uri);

/** Read size + MIME type of a local file (`file://` / `ph://` uri from the picker or camera). */
export async function fileFromUri(uri: string, kind: MediaKind = 'image') {
  const blob = await (await fetch(uri)).blob();
  const name = uri.split(/[?#]/)[0]!.split('/').pop() || (kind === 'video' ? 'video.mp4' : 'photo.jpg');
  const ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  const mimeType = blob.type || EXT_MIME[ext] || (kind === 'video' ? 'video/mp4' : 'image/jpeg');
  return { uri, mimeType, size: blob.size, name };
}

/** Upload one post media item (presign purpose `post`) and return the `media[]` entry for POST /posts. */
export async function uploadPostMedia(uri: string, kind: MediaKind) {
  if (isRemoteUri(uri)) return { url: uri, type: kind };
  const file = await fileFromUri(uri, kind);
  const r = await mediaApi.upload(file, 'post');
  return { url: r.publicUrl, type: kind };
}

/** AUTH-08 avatar (image). Returns the new avatar URL; the server sets it on the profile. */
export async function uploadAvatarFromUri(uri: string) {
  const file = await fileFromUri(uri, 'image');
  return mediaApi.uploadAvatar(file);
}

/** Upload a profile cover image (presign purpose `cover`) and return its public URL. */
export async function uploadCoverMedia(uri: string) {
  if (isRemoteUri(uri)) return uri;
  const file = await fileFromUri(uri, 'image');
  const r = await mediaApi.upload(file, 'cover');
  return r.publicUrl;
}

/** Profile cover: presign purpose `cover`, then PATCH /users/me { cover }. */
export async function uploadCoverFromUri(uri: string) {
  return usersApi.updateMe({ cover: await uploadCoverMedia(uri) });
}

// ---------- Reports ----------

/** Fallback reasons until /taxonomy/report_reason loads (keys from the API docs). */
export const DEFAULT_REPORT_REASONS: { key: string; label: string }[] = [
  { key: 'nudity', label: 'Nudity' },
  { key: 'offensive_language', label: 'Offensive Language' },
  { key: 'someone_else', label: 'Someone Else' },
  { key: 'other', label: 'Other' },
];

/** Shown when the server answers a review gate with a reason code. */
export function reviewGateMessage(reason: string | undefined) {
  if (!reason) return 'Only guests who attended this event can leave a review.';
  const r = reason.toLowerCase();
  if (r.includes('not_ended') || r.includes('not ended') || r.includes('event_not_over') || r.includes('upcoming')) return 'You can review this event once it has ended.';
  if (r.includes('check') || r.includes('ticket') || r.includes('attend')) return 'Only guests who checked in to this event can leave a review.';
  return /^[a-z0-9_]+$/.test(reason) ? reason.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : reason;
}

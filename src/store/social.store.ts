import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { API_ENABLED, followsApi, postsApi, reportsApi, usersApi } from '@/api';
import { mapComment, mapPost, uploadPostMedia } from '@/api/ext/social';
import type { ReportTarget } from '@/api/types';
import { COMMENTS, POSTS, USERS } from '@/data/mock';
import type { Comment, EventItem, MediaKind, Post, User } from '@/data/types';
import { uid } from '@/lib/format';
import { zustandStorage } from '@/lib/storage';

export type ReportReason = 'Nudity' | 'Offensive Language' | 'Someone Else' | 'Other';

/** Fields of a new / edited post as the Create Post flow produces them (local uris until uploaded). */
export type PostInput = {
  media: string[];
  mediaKinds?: MediaKind[];
  caption: string;
  location?: string;
  isPublic: boolean;
  organizationId?: string;
  eventId?: string;
};

type SocialState = {
  posts: Post[];
  comments: Comment[];
  following: string[]; // user ids I follow
  followers: string[];
  followRequests: string[];
  reports: { id: string; postId: string; reason: ReportReason | string; comment: string; at: string; targetType?: ReportTarget; receiptId?: string }[];

  // ---- API mode caches ----
  /** Users seen in API responses (authors, followers, profiles), keyed by app id (`'me'` for myself). */
  users: Record<string, User>;
  /** Users I asked to follow whose private account hasn't accepted yet. */
  requested: string[];
  /** Follow request id per requesting user (accept / decline take the request id). */
  requestIds: Record<string, string>;
  /** Reply count per top-level comment (server `replies`). */
  replyCounts: Record<string, number>;
  /** Users I blocked. */
  blocked: string[];
  /** Partial events embedded in posts (event strip), for events not in the catalog. */
  postEvents: Record<string, EventItem>;

  toggleLike: (postId: string) => Promise<void>;
  toggleSave: (postId: string) => Promise<void>;
  share: (postId: string) => Promise<void>;
  addPost: (p: Omit<Post, 'id' | 'likes' | 'comments' | 'shares' | 'saves' | 'createdAt'>) => Post;
  /** Edit caption / location / visibility / organization tag of one of my posts. */
  updatePost: (id: string, patch: Partial<Pick<Post, 'caption' | 'location' | 'isPublic' | 'organizationId' | 'eventId' | 'media' | 'mediaKinds'>>) => void;
  deletePost: (id: string) => void;
  /** API: upload media → POST /posts. Mock: addPost. */
  publishPost: (input: PostInput) => Promise<Post>;
  /** API: PATCH /posts/:id (caption, location, visibility). Mock: updatePost. */
  editPost: (id: string, input: PostInput) => Promise<void>;
  /** API: DELETE /posts/:id. Mock: deletePost. */
  removePost: (id: string) => Promise<void>;
  addComment: (postId: string, text: string, parentId?: string) => Promise<void>;
  toggleCommentLike: (commentId: string) => Promise<void>;
  /** Delete a comment (mine, or any on my post). API: DELETE /comments/:id. Removes it (and its replies) locally. */
  deleteComment: (commentId: string) => Promise<void>;
  toggleFollow: (userId: string) => Promise<void>;
  isFollowing: (userId: string) => boolean;
  removeFollower: (userId: string) => Promise<void>;
  acceptRequest: (userId: string) => Promise<void>;
  declineRequest: (userId: string) => Promise<void>;
  /** Report a post (default), comment, user or event. API: `reason` is a report_reason taxonomy key. */
  report: (targetId: string, reason: ReportReason | string, comment: string, targetType?: ReportTarget) => Promise<void>;
  block: (userId: string) => Promise<void>;
  unblock: (userId: string) => Promise<void>;

  upsertPosts: (posts: Post[]) => void;
  upsertUsers: (users: User[]) => void;
  /** Merge comments; with `parentId` they become (the loaded page of) that comment's replies. */
  upsertComments: (comments: Comment[], parentId?: string, replyCounts?: Record<string, number>) => void;
};

const initialFollowers = USERS.filter((u) => u.id.startsWith('u_f')).map((u) => u.id);

/** Server ids are 24-char hex; anything else is bundled mock data, dropped once real data arrives. */
export const isServerId = (id: string) => /^[a-f0-9]{24}$/i.test(id);

const without = (list: string[], id: string) => list.filter((x) => x !== id);
const withId = (list: string[], id: string) => (list.includes(id) ? list : [...list, id]);

export const useSocialStore = create<SocialState>()(
  persist(
    (set, get) => {
      const patchPost = (id: string, fn: (p: Post) => Post) => set((s) => ({ posts: s.posts.map((p) => (p.id === id ? fn(p) : p)) }));
      const patchComment = (id: string, fn: (c: Comment) => Comment) =>
        set((s) => ({
          comments: s.comments.map((c) =>
            c.id === id ? fn(c) : c.replies?.some((r) => r.id === id) ? { ...c, replies: c.replies.map((r) => (r.id === id ? fn(r) : r)) } : c,
          ),
        }));
      const findComment = (id: string) => {
        for (const c of get().comments) {
          if (c.id === id) return c;
          const r = c.replies?.find((x) => x.id === id);
          if (r) return r;
        }
        return undefined;
      };

      return {
        // API mode starts empty: feeds, comments and the follow graph load from the server.
        posts: API_ENABLED ? [] : POSTS,
        comments: API_ENABLED ? [] : COMMENTS,
        following: API_ENABLED ? [] : ['u_kesha', 'u_f0', 'u_f1', 'u_f2'],
        followers: API_ENABLED ? [] : initialFollowers,
        followRequests: API_ENABLED ? [] : ['u_f3', 'u_f4', 'u_f5', 'u_f6', 'u_talan', 'u_robert'],
        reports: [],
        users: {},
        requested: [],
        requestIds: {},
        replyCounts: {},
        blocked: [],
        postEvents: {},

        toggleLike: async (postId) => {
          const before = get().posts.find((p) => p.id === postId);
          if (!before) return;
          const liked = !before.likedByMe;
          patchPost(postId, (p) => ({ ...p, likedByMe: liked, likes: Math.max(0, p.likes + (liked ? 1 : -1)) }));
          if (!API_ENABLED) return;
          try {
            const r = await (liked ? postsApi.like(postId) : postsApi.unlike(postId));
            patchPost(postId, (p) => ({ ...p, likedByMe: r.active, likes: r.count ?? p.likes }));
          } catch (e) {
            patchPost(postId, (p) => ({ ...p, likedByMe: before.likedByMe, likes: before.likes }));
            throw e;
          }
        },
        toggleSave: async (postId) => {
          const before = get().posts.find((p) => p.id === postId);
          if (!before) return;
          const saved = !before.savedByMe;
          patchPost(postId, (p) => ({ ...p, savedByMe: saved, saves: Math.max(0, p.saves + (saved ? 1 : -1)) }));
          if (!API_ENABLED) return;
          try {
            const r = await (saved ? postsApi.save(postId) : postsApi.unsave(postId));
            patchPost(postId, (p) => ({ ...p, savedByMe: r.active, saves: r.count ?? p.saves }));
          } catch (e) {
            patchPost(postId, (p) => ({ ...p, savedByMe: before.savedByMe, saves: before.saves }));
            throw e;
          }
        },
        share: async (postId) => {
          patchPost(postId, (p) => ({ ...p, shares: p.shares + 1 }));
          if (API_ENABLED) await postsApi.share(postId).catch(() => undefined);
        },
        addPost: (p) => {
          const post: Post = { ...p, id: uid('p'), likes: 0, comments: 0, shares: 0, saves: 0, createdAt: new Date().toISOString() };
          set((s) => ({ posts: [post, ...s.posts] }));
          return post;
        },
        updatePost: (id, patch) =>
          set((s) => ({ posts: s.posts.map((p) => (p.id === id ? { ...p, ...patch, editedAt: new Date().toISOString() } : p)) })),
        deletePost: (id) => set((s) => ({ posts: s.posts.filter((p) => p.id !== id) })),

        publishPost: async (input) => {
          if (!API_ENABLED) return get().addPost({ authorId: 'me', ...input });
          const kinds = input.mediaKinds ?? [];
          // Uploads run one by one so a failure points at a single file and nothing is posted half-uploaded.
          const media: { url: string; type: MediaKind }[] = [];
          for (let i = 0; i < input.media.length; i++) media.push(await uploadPostMedia(input.media[i]!, kinds[i] ?? 'image'));
          const dto = await postsApi.create({
            media,
            caption: input.caption || undefined,
            location: input.location || undefined,
            visibility: input.isPublic ? 'public' : 'followers',
            eventId: input.eventId,
            // S1: Owners / Event Managers post as the organization (the server forces it public).
            organizationId: input.organizationId,
          });
          const post = mapPost(dto);
          set((s) => ({ posts: [post, ...s.posts.filter((p) => p.id !== post.id)] }));
          return post;
        },
        editPost: async (id, input) => {
          if (!API_ENABLED) {
            get().updatePost(id, input);
            return;
          }
          const dto = await postsApi.update(id, {
            caption: input.caption,
            location: input.location ?? '',
            visibility: input.isPublic ? 'public' : 'followers',
          });
          const post = mapPost(dto);
          set((s) => ({ posts: s.posts.map((p) => (p.id === id ? { ...post, editedAt: post.editedAt ?? new Date().toISOString() } : p)) }));
        },
        removePost: async (id) => {
          if (API_ENABLED) await postsApi.remove(id);
          get().deletePost(id);
        },

        addComment: async (postId, text, parentId) => {
          if (!API_ENABLED) {
            const c: Comment = { id: uid('c'), postId, authorId: 'me', text, likes: 0, createdAt: new Date().toISOString() };
            set((s) => ({
              comments: parentId
                ? s.comments.map((x) => (x.id === parentId ? { ...x, replies: [...(x.replies ?? []), c] } : x))
                : [c, ...s.comments],
              posts: s.posts.map((p) => (p.id === postId ? { ...p, comments: p.comments + 1 } : p)),
            }));
            return;
          }
          const c = mapComment(await postsApi.comment(postId, text, parentId));
          set((s) => ({
            comments: parentId
              ? s.comments.map((x) => (x.id === parentId ? { ...x, replies: [...(x.replies ?? []), c] } : x))
              : [c, ...s.comments],
            replyCounts: parentId ? { ...s.replyCounts, [parentId]: (s.replyCounts[parentId] ?? 0) + 1 } : s.replyCounts,
            posts: s.posts.map((p) => (p.id === postId ? { ...p, comments: p.comments + 1 } : p)),
          }));
        },
        toggleCommentLike: async (commentId) => {
          const before = findComment(commentId);
          if (!before) return;
          const liked = !before.likedByMe;
          patchComment(commentId, (c) => ({ ...c, likedByMe: liked, likes: Math.max(0, c.likes + (liked ? 1 : -1)) }));
          if (!API_ENABLED) return;
          try {
            const r = await (liked ? postsApi.likeComment(commentId) : postsApi.unlikeComment(commentId));
            patchComment(commentId, (c) => ({ ...c, likedByMe: r.active, likes: r.count ?? c.likes }));
          } catch (e) {
            patchComment(commentId, (c) => ({ ...c, likedByMe: before.likedByMe, likes: before.likes }));
            throw e;
          }
        },

        deleteComment: async (commentId) => {
          const target = findComment(commentId);
          if (!target) return;
          if (API_ENABLED) await postsApi.deleteComment(commentId);
          const parent = get().comments.find((c) => c.replies?.some((r) => r.id === commentId));
          // A deleted top-level comment takes its replies with it (the server deletes them too), so they come off the
          // post count as well — API: all of them, including replies not loaded yet (server reply count).
          const loadedReplies = target.replies?.length ?? 0;
          const removed = parent ? 1 : 1 + (API_ENABLED ? Math.max(get().replyCounts[commentId] ?? 0, loadedReplies) : loadedReplies);
          set((s) => ({
            comments: parent
              ? s.comments.map((c) => (c.id === parent.id ? { ...c, replies: (c.replies ?? []).filter((r) => r.id !== commentId) } : c))
              : s.comments.filter((c) => c.id !== commentId),
            replyCounts: parent ? { ...s.replyCounts, [parent.id]: Math.max(0, (s.replyCounts[parent.id] ?? 1) - 1) } : s.replyCounts,
            posts: s.posts.map((p) => (p.id === target.postId ? { ...p, comments: Math.max(0, p.comments - removed) } : p)),
          }));
        },

        toggleFollow: async (userId) => {
          if (!API_ENABLED) {
            set((s) => ({
              following: s.following.includes(userId) ? s.following.filter((f) => f !== userId) : [...s.following, userId],
            }));
            return;
          }
          const s0 = get();
          const wasFollowing = s0.following.includes(userId);
          const wasRequested = s0.requested.includes(userId);
          const undo = wasFollowing || wasRequested;
          const bumpFollowers = (n: number) =>
            set((s) => (s.users[userId] ? { users: { ...s.users, [userId]: { ...s.users[userId]!, followers: n } } } : {}));
          // Optimistic: unfollow / cancel request, or follow (a private account turns it into "requested").
          set((s) => ({ following: undo ? without(s.following, userId) : withId(s.following, userId), requested: without(s.requested, userId) }));
          try {
            if (undo) {
              const r = await followsApi.unfollowUser(userId);
              if (typeof r?.followers === 'number') bumpFollowers(r.followers);
            } else {
              const r = await followsApi.followUser(userId);
              set((s) => ({
                following: r.state === 'following' ? withId(s.following, userId) : without(s.following, userId),
                requested: r.state === 'requested' ? withId(s.requested, userId) : without(s.requested, userId),
              }));
              if (typeof r.followers === 'number') bumpFollowers(r.followers);
            }
          } catch (e) {
            set((s) => ({
              following: wasFollowing ? withId(s.following, userId) : without(s.following, userId),
              requested: wasRequested ? withId(s.requested, userId) : without(s.requested, userId),
            }));
            throw e;
          }
        },
        isFollowing: (userId) => get().following.includes(userId),
        removeFollower: async (userId) => {
          const before = get().followers;
          set((s) => ({ followers: s.followers.filter((f) => f !== userId) }));
          if (!API_ENABLED) return;
          try {
            await followsApi.removeFollower(userId);
          } catch (e) {
            set({ followers: before });
            throw e;
          }
        },
        acceptRequest: async (userId) => {
          if (API_ENABLED) {
            const reqId = get().requestIds[userId];
            if (reqId) await followsApi.acceptRequest(reqId);
          }
          set((s) => ({ followRequests: s.followRequests.filter((f) => f !== userId), followers: [userId, ...without(s.followers, userId)] }));
        },
        declineRequest: async (userId) => {
          if (API_ENABLED) {
            const reqId = get().requestIds[userId];
            if (reqId) await followsApi.declineRequest(reqId);
          }
          set((s) => ({ followRequests: s.followRequests.filter((f) => f !== userId) }));
        },
        report: async (targetId, reason, comment, targetType = 'post') => {
          let receiptId: string | undefined;
          if (API_ENABLED) receiptId = (await reportsApi.create(targetType, targetId, reason, comment || undefined)).receiptId;
          set((s) => ({
            reports: [
              ...s.reports.filter((r) => !(receiptId && r.receiptId === receiptId)),
              { id: receiptId ?? uid('r'), postId: targetId, reason, comment, at: new Date().toISOString(), targetType, receiptId },
            ],
          }));
        },
        block: async (userId) => {
          if (API_ENABLED) await usersApi.block(userId);
          set((s) => ({
            blocked: withId(s.blocked, userId),
            following: without(s.following, userId),
            followers: without(s.followers, userId),
            requested: without(s.requested, userId),
          }));
        },
        unblock: async (userId) => {
          if (API_ENABLED) await usersApi.unblock(userId);
          set((s) => ({ blocked: without(s.blocked, userId) }));
        },

        upsertPosts: (incoming) =>
          set((s) => {
            const map = new Map((API_ENABLED ? s.posts.filter((p) => isServerId(p.id)) : s.posts).map((p) => [p.id, p]));
            for (const p of incoming) map.set(p.id, p);
            return { posts: [...map.values()] };
          }),
        upsertUsers: (incoming) =>
          set((s) => {
            const users = { ...s.users };
            for (const u of incoming) {
              const prev = users[u.id];
              // A post author carries only name/avatar — don't wipe a full profile with it.
              users[u.id] = prev ? { ...prev, ...Object.fromEntries(Object.entries(u).filter(([, v]) => v !== '' && v !== undefined)) } : u;
            }
            return { users };
          }),
        upsertComments: (incoming, parentId, counts) =>
          set((s) => {
            const replyCounts = counts ? { ...s.replyCounts, ...counts } : s.replyCounts;
            if (parentId) {
              return {
                replyCounts,
                comments: s.comments.map((c) => {
                  if (c.id !== parentId) return c;
                  const map = new Map((c.replies ?? []).map((r) => [r.id, r]));
                  for (const r of incoming) map.set(r.id, r);
                  return { ...c, replies: [...map.values()].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) };
                }),
              };
            }
            const map = new Map((API_ENABLED ? s.comments.filter((c) => isServerId(c.id)) : s.comments).map((c) => [c.id, c]));
            for (const c of incoming) map.set(c.id, { ...c, replies: map.get(c.id)?.replies ?? c.replies });
            return { comments: [...map.values()], replyCounts };
          }),
      };
    },
    {
      name: 'nest.social',
      storage: zustandStorage,
      // API mode: drop mock posts / comments / follow ids persisted by an older mock build.
      merge: (persisted, current) => {
        const p = { ...((persisted ?? {}) as Partial<SocialState>) };
        if (API_ENABLED) {
          if (p.posts) p.posts = p.posts.filter((x) => isServerId(x.id));
          if (p.comments) p.comments = p.comments.filter((x) => isServerId(x.id));
          for (const k of ['following', 'followers', 'followRequests'] as const) if (p[k]) p[k] = p[k]!.filter(isServerId);
        }
        return { ...current, ...p };
      },
      version: 1,
      // v1: seed mock posts added since (e.g. organization posts) into existing installs (mock mode only).
      migrate: (persisted, version) => {
        const s = persisted as SocialState;
        if (!API_ENABLED && version < 1 && s?.posts) {
          const have = new Set(s.posts.map((p) => p.id));
          s.posts = [...s.posts, ...POSTS.filter((p) => !have.has(p.id))];
        }
        return s;
      },
    },
  ),
);

/**
 * Data hooks for the social feature. Each hook returns the mock-store view unchanged when the API is off,
 * and loads / paginates from the server when `API_ENABLED`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { API_ENABLED, errorMessage, followsApi, getSelfId, isApiError, mapEvent, mapUser, organizationsApi, postsApi, usersApi } from '@/api';
import { mapComment, mapPost, mapPostAuthor, relationshipOf, type Relationship, fetchRelationship } from '@/api/ext/social';
import type { CommentDto, EventDto, PostDto, PublicUserDto, Schema } from '@/api/types';
import { findUser } from '@/data/mock';
import type { Comment, EventItem, Post, User } from '@/data/types';
import { useAuthStore, useEventsStore, useSocialStore } from '@/store';

const PAGE = 20;

// ---------- Cache helpers ----------

/** Put posts (and their authors / embedded events) into the stores; returns the mapped posts. */
export function ingestPosts(dtos: PostDto[]) {
  const posts = dtos.map(mapPost);
  const st = useSocialStore.getState();
  st.upsertPosts(posts);
  upsertAuthors(dtos.map((d) => d.author));
  // Posts embed a partial event; keep it beside the catalog (not in it) so the event strip can render.
  const partial = dtos.filter((d) => d.event?.id && d.event.title);
  if (partial.length) {
    const cache: Record<string, EventItem> = {};
    for (const d of partial) {
      try {
        const e = d.event as Partial<EventDto> & { city?: string };
        cache[e.id!] = mapEvent({ ticketTypes: [], status: 'published', endAt: e.startAt ?? '', ...e, location: e.location ?? { city: e.city } } as never);
      } catch {
        // Unmappable partial event: the post still shows, without the event strip.
      }
    }
    useSocialStore.setState((s) => ({ postEvents: { ...s.postEvents, ...cache } }));
  }
  return posts;
}

/**
 * Deleted comments must vanish, not show up as a "[deleted]" / "Deleted" tombstone (older servers returned them).
 */
const TOMBSTONE_TEXT = new Set(['[deleted]', 'deleted', '[removed]']);
/** A tombstone's text (also used to hide ones persisted in the local cache by an older build). */
export function isTombstoneText(text: string | undefined) {
  return TOMBSTONE_TEXT.has((text ?? '').trim().toLowerCase());
}
export function isDeletedComment(c: CommentDto) {
  const x = c as CommentDto & { deleted?: boolean; deletedAt?: string | null; isDeleted?: boolean };
  return !!(x.deleted || x.isDeleted || x.deletedAt) || isTombstoneText(c.text);
}

/** Upsert comments (tombstones dropped); returns the ids that were kept. */
export function ingestComments(all: CommentDto[], parentId?: string) {
  const dtos = all.filter((d) => !isDeletedComment(d));
  const st = useSocialStore.getState();
  upsertAuthors(dtos.map((d) => d.author));
  st.upsertComments(dtos.map(mapComment), parentId, Object.fromEntries(dtos.map((d) => [d.id, d.replies ?? 0])));
  return dtos.map((d) => d.id);
}

/** Authors carry only name / avatar / verified: add unknown users, refresh just those fields on known ones. */
function upsertAuthors(authors: PostDto['author'][]) {
  const known = useSocialStore.getState().users;
  useSocialStore.getState().upsertUsers(
    authors.map((a) => {
      const u = mapPostAuthor(a);
      const prev = known[u.id];
      return prev ? { ...prev, displayName: u.displayName || prev.displayName, avatar: u.avatar || prev.avatar, verified: u.verified ?? prev.verified } : u;
    }),
  );
}

export function ingestUsers(dtos: PublicUserDto[]) {
  const users = dtos.map(mapUser);
  useSocialStore.getState().upsertUsers(users);
  return users;
}

/** A user by app id: myself from the auth store, then the API cache, then the mock directory. */
export function useUser(id: string | undefined): User {
  const me = useAuthStore((s) => s.user);
  const cached = useSocialStore((s) => (id ? s.users[id] : undefined));
  return useMemo(() => {
    if (!id || id === 'me') return me;
    if (cached) return cached;
    if (!API_ENABLED) return findUser(id);
    // Unknown server user (not loaded yet): a neutral placeholder instead of the mock "me".
    return mapPostAuthor({ id, name: '', verified: false });
  }, [id, me, cached]);
}

/** Non-hook lookup for callbacks / toasts. */
export function getUser(id: string): User {
  if (id === 'me') return useAuthStore.getState().user;
  return useSocialStore.getState().users[id] ?? (API_ENABLED ? mapPostAuthor({ id, name: '', verified: false }) : findUser(id));
}

// ---------- Generic paged loader ----------

type PageResult<T> = { items: T[]; next: string | number | null };

/** Loads page after page; `fetchPage(cursorOrPage)` returns the items and the next cursor / page (null = end). */
export function usePagedLoader<T>(fetchPage: (next: string | number | null) => Promise<PageResult<T>>, deps: unknown[], enabled = API_ENABLED) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const next = useRef<string | number | null>(null);
  const done = useRef(false);
  const busy = useRef(false);
  const gen = useRef(0);
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;

  const load = useCallback(
    async (reset: boolean) => {
      if (!enabled) return;
      if (busy.current && !reset) return;
      if (!reset && done.current) return;
      const g = reset ? ++gen.current : gen.current;
      busy.current = true;
      if (reset) {
        next.current = null;
        done.current = false;
      }
      setLoading(true);
      try {
        const r = await fetchRef.current(reset ? null : next.current);
        if (g !== gen.current) return;
        next.current = r.next;
        done.current = r.next == null;
        setItems((prev) => (reset ? r.items : [...prev, ...r.items]));
        setError(null);
        setErrorCode(null);
      } catch (e) {
        if (g !== gen.current) return;
        setError(errorMessage(e));
        setErrorCode(isApiError(e) ? e.code : null);
      } finally {
        if (g === gen.current) {
          busy.current = false;
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [enabled],
  );

  useEffect(() => {
    if (!enabled) return;
    setItems([]);
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, load, ...deps]);

  const refresh = useCallback(() => {
    setRefreshing(true);
    return load(true);
  }, [load]);
  const loadMore = useCallback(() => load(false), [load]);

  return { items, setItems, loading, refreshing, error, errorCode, refresh, loadMore, hasMore: !done.current };
}

const nextPage = (p: { page: number; totalPages: number }) => (p.page < p.totalPages ? p.page + 1 : null);

// ---------- Feed ----------

export type FeedTab = 'forYou' | 'following';

/** Social feed. API: GET /posts/feed (cursor) per tab. Mock: all posts / posts of people I follow. */
export function useFeed(tab: FeedTab) {
  const posts = useSocialStore((s) => s.posts);
  const following = useSocialStore((s) => s.following);
  const loader = usePagedLoader<string>(
    async (cursor) => {
      const r = await postsApi.feed({ tab: tab === 'following' ? 'following' : 'foryou', cursor: (cursor as string) ?? undefined, limit: 10 });
      return { items: ingestPosts(r.data).map((p) => p.id), next: r.pagination.nextCursor ?? null };
    },
    [tab],
  );
  const blocked = useSocialStore((s) => s.blocked);

  const data = useMemo(() => {
    if (!API_ENABLED) return tab === 'following' ? posts.filter((p) => following.includes(p.authorId)) : posts;
    const byId = new Map(posts.map((p) => [p.id, p]));
    const seen = new Set<string>();
    return loader.items
      .filter((id) => (seen.has(id) ? false : (seen.add(id), true)))
      .map((id) => byId.get(id))
      .filter((p): p is Post => !!p && !blocked.includes(p.authorId));
  }, [posts, following, tab, loader.items, blocked]);

  return { data, ...loader };
}

/** API: load the people I follow (so Follow / Following buttons are right) and my pending follow requests count. */
export function useMyFollowingSync() {
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  useEffect(() => {
    if (!API_ENABLED || !signedIn) return;
    const self = getSelfId();
    if (!self) return;
    followsApi
      .following(self, { limit: 100 })
      .then((r) => {
        const users = ingestUsers(r.data.map((x) => x.user));
        useSocialStore.setState({ following: users.map((u) => u.id) });
      })
      .catch(() => undefined);
    followsApi
      .organizations({ limit: 100 })
      .then((r) => useEventsStore.setState({ followedOrgs: r.data.map((o) => o.id) }))
      .catch(() => undefined);
  }, [signedIn]);
}

// ---------- Single post ----------

/** A post by id; API mode refreshes it from GET /posts/:id. */
export function usePost(id: string | undefined) {
  const post = useSocialStore((s) => s.posts.find((p) => p.id === id));
  const [loading, setLoading] = useState(API_ENABLED && !!id);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [followersOnly, setFollowersOnly] = useState(false);

  const reload = useCallback(async () => {
    if (!API_ENABLED || !id) return;
    setLoading(true);
    try {
      ingestPosts([await postsApi.get(id)]);
      setError(null);
      setNotFound(false);
      setFollowersOnly(false);
    } catch (e) {
      if (isApiError(e) && (e.status === 404 || e.status === 403)) {
        setNotFound(true);
        // X19: a followers-only post opened by a non-follower.
        setFollowersOnly(e.code === 'FOLLOWERS_ONLY');
        useSocialStore.getState().deletePost(id);
      } else setError(errorMessage(e, 'Could not load this post'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { post, loading: loading && !post, error, notFound, followersOnly, reload };
}

// ---------- Comments ----------

export type CommentSort = 'best' | 'newest';

/** Top-level comments of a post, sorted. API: GET /posts/:id/comments (page) + replies on demand. */
export function useComments(postId: string, sort: CommentSort) {
  const comments = useSocialStore((s) => s.comments);
  const loader = usePagedLoader<string>(
    async (page) => {
      const r = await postsApi.comments(postId, { sort, page: (page as number) ?? 1, limit: PAGE });
      return { items: ingestComments(r.data), next: nextPage(r.pagination) };
    },
    [postId, sort],
  );

  const list = useMemo(() => {
    if (!API_ENABLED) {
      const mine = comments.filter((c) => c.postId === postId);
      return [...mine].sort((a, b) =>
        sort === 'best' ? b.likes - a.likes : new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    }
    const byId = new Map(comments.map((c) => [c.id, c]));
    const ids = new Set(loader.items);
    // Comments I just wrote (not in a loaded page yet) go first.
    const fresh = comments.filter((c) => c.postId === postId && !ids.has(c.id) && c.authorId === 'me');
    const seen = new Set<string>();
    const paged = loader.items.filter((id) => (seen.has(id) ? false : (seen.add(id), true))).map((id) => byId.get(id)).filter((c): c is Comment => !!c);
    return [...fresh, ...paged];
  }, [comments, postId, sort, loader.items]);

  return { comments: list, ...loader };
}

/** Load (more) replies of one comment: GET /posts/:id/comments?parentId=. */
export async function loadReplies(postId: string, parentId: string, page = 1) {
  const r = await postsApi.comments(postId, { parentId, page, limit: 50, sort: 'newest' });
  ingestComments(r.data, parentId);
  return nextPage(r.pagination);
}

// ---------- Profiles ----------

/** Another user's profile: GET /users/:id + relationship. Mock: the mock directory. */
export function useProfile(userId: string | undefined) {
  const user = useUser(userId);
  const [loading, setLoading] = useState(API_ENABLED && !!userId && userId !== 'me');
  const [error, setError] = useState<string | null>(null);
  const [relationship, setRelationship] = useState<Relationship | null>(null);
  const [isPrivate, setPrivate] = useState(false);

  const reload = useCallback(async () => {
    if (!API_ENABLED || !userId || userId === 'me') return;
    setLoading(true);
    try {
      const dto = await usersApi.get(userId);
      ingestUsers([dto]);
      setPrivate(!!dto.privateAccount);
      const rel = relationshipOf(dto) ?? (await fetchRelationship(userId).catch(() => null));
      setRelationship(rel);
      if (rel) {
        useSocialStore.setState((s) => ({
          following: rel.following ? [...s.following.filter((x) => x !== userId), userId] : s.following.filter((x) => x !== userId),
          requested: rel.requested ? [...s.requested.filter((x) => x !== userId), userId] : s.requested.filter((x) => x !== userId),
          blocked: rel.blocked ? [...s.blocked.filter((x) => x !== userId), userId] : s.blocked.filter((x) => x !== userId),
        }));
      }
      setError(null);
    } catch (e) {
      setError(errorMessage(e, 'Could not load this profile'));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { user, loading, error, relationship, isPrivate, reload };
}

/** Posts of a user (myself with `'me'`). API: GET /users/:id/posts (page). */
export function useUserPosts(userId: string | undefined) {
  const posts = useSocialStore((s) => s.posts);
  const serverId = userId === 'me' ? getSelfId() : userId;
  const loader = usePagedLoader<string>(
    async (page) => {
      const r = await postsApi.ofUser(serverId!, { page: (page as number) ?? 1, limit: 30 });
      return { items: ingestPosts(r.data).map((p) => p.id), next: nextPage(r.pagination) };
    },
    [serverId],
    API_ENABLED && !!serverId,
  );
  const data = useMemo(() => {
    if (!API_ENABLED) return posts.filter((p) => p.authorId === userId && p.isPublic && !p.organizationId);
    const byId = new Map(posts.map((p) => [p.id, p]));
    const ids = new Set(loader.items);
    // My new posts appear before the next refresh.
    const fresh = userId === 'me' ? posts.filter((p) => p.authorId === 'me' && !ids.has(p.id) && !p.organizationId) : [];
    return [...fresh, ...loader.items.map((id) => byId.get(id)).filter((p): p is Post => !!p)];
  }, [posts, userId, loader.items]);
  return { data, ...loader };
}

/** Posts made as an organization. API: GET /organizations/:id/posts (S2, page). Mock: posts tagged with the org. */
export function useOrganizationPosts(orgId: string | undefined) {
  const posts = useSocialStore((s) => s.posts);
  const loader = usePagedLoader<string>(
    async (page) => {
      const r = await organizationsApi.posts(orgId!, (page as number) ?? 1, 30);
      return { items: ingestPosts(r.data).map((p) => p.id), next: nextPage(r.pagination) };
    },
    [orgId],
    API_ENABLED && !!orgId,
  );
  const data = useMemo(() => {
    // Mock: private posts only show to their author.
    if (!API_ENABLED) return posts.filter((p) => p.organizationId === orgId && (p.isPublic || p.authorId === 'me'));
    const byId = new Map(posts.map((p) => [p.id, p]));
    const ids = new Set(loader.items);
    // Org posts cached but not in a loaded page yet (e.g. one I just published) go first.
    const fresh = posts.filter((p) => p.organizationId === orgId && !ids.has(p.id));
    return [...fresh, ...loader.items.map((id) => byId.get(id)).filter((p): p is Post => !!p)];
  }, [posts, orgId, loader.items]);
  return { data, ...loader };
}

/** A `UserEventCardDto` as a minimal event for `EventCard` (cards carry no ticket types). */
function mapEventCard(c: Schema<'UserEventCardDto'>): EventItem {
  return mapEvent({ ticketTypes: [], visibility: 'public', ...c, endAt: c.endAt ?? c.startAt, location: { city: c.city } } as never);
}

/**
 * Events a user attends (API only): GET /users/:id/events?scope= (S5, page). The catalog copy wins when loaded.
 * `errorCode` is ATTENDANCE_HIDDEN / PRIVATE_ACCOUNT when the user keeps attendance private.
 */
export function useUserEvents(userId: string | undefined, scope: 'upcoming' | 'past', enabled = true) {
  const events = useEventsStore((s) => s.events);
  const [cards, setCards] = useState<Record<string, EventItem>>({});
  const loader = usePagedLoader<string>(
    async (page) => {
      const r = await usersApi.events(userId!, scope, (page as number) ?? 1, PAGE);
      const mapped = r.data.map(mapEventCard);
      setCards((c) => ({ ...c, ...Object.fromEntries(mapped.map((e) => [e.id, e])) }));
      return { items: mapped.map((e) => e.id), next: nextPage(r.pagination) };
    },
    [userId, scope],
    API_ENABLED && enabled && !!userId,
  );
  const data = useMemo(() => {
    const byId = new Map(events.map((e) => [e.id, e]));
    return loader.items.map((id) => byId.get(id) ?? cards[id]).filter((e): e is EventItem => !!e);
  }, [events, cards, loader.items]);
  return { data, ...loader };
}

// ---------- Friends ----------

export type FriendsTab = 'followers' | 'following' | 'requests';

/** My followers / following / incoming follow requests. API: page lists; mock: id lists in the social store. */
export function useFriends(tab: FriendsTab) {
  const followers = useSocialStore((s) => s.followers);
  const following = useSocialStore((s) => s.following);
  const followRequests = useSocialStore((s) => s.followRequests);
  const [total, setTotal] = useState<number | null>(null);
  const loader = usePagedLoader<string>(
    async (page) => {
      const self = getSelfId();
      if (!self) return { items: [], next: null };
      const q = { page: (page as number) ?? 1, limit: PAGE };
      const r = tab === 'followers' ? await followsApi.followers(self, q) : tab === 'following' ? await followsApi.following(self, q) : await followsApi.requests(q);
      const users = ingestUsers(r.data.map((x) => x.user));
      const ids = users.map((u) => u.id);
      if (q.page === 1) setTotal(r.pagination.total);
      // Keep the store lists (drive Follow back / Following buttons) in step with what we've seen.
      useSocialStore.setState((s) => {
        const merge = (list: string[]) => (q.page === 1 ? ids : [...list.filter((x) => !ids.includes(x)), ...ids]);
        if (tab === 'followers') return { followers: merge(s.followers) };
        if (tab === 'following') return { following: merge(s.following) };
        return {
          followRequests: merge(s.followRequests),
          requestIds: { ...s.requestIds, ...Object.fromEntries(r.data.map((x, i) => [ids[i]!, x.id])) },
        };
      });
      return { items: ids, next: nextPage(r.pagination) };
    },
    [tab],
  );

  // The store list is the source of truth for the rows (accept / remove / unfollow update it immediately).
  const storeIds = tab === 'followers' ? followers : tab === 'following' ? following : followRequests;
  const ids = useMemo(() => (API_ENABLED ? loader.items.filter((x) => storeIds.includes(x)) : storeIds), [storeIds, loader.items]);
  const removedLocally = API_ENABLED && total != null ? loader.items.length - ids.length : 0;
  return { ids, total: API_ENABLED && total != null ? Math.max(0, total - removedLocally) : ids.length, ...loader };
}

// ---------- Saved posts / blocks (no screens yet — ready for a Saved / Blocked list) ----------

/** API: GET /posts/saved (page). Mock: posts I saved. */
export function useSavedPosts() {
  const posts = useSocialStore((s) => s.posts);
  const loader = usePagedLoader<string>(async (page) => {
    const r = await postsApi.saved({ page: (page as number) ?? 1, limit: 30 });
    return { items: ingestPosts(r.data).map((p) => p.id), next: nextPage(r.pagination) };
  }, []);
  const data = useMemo(() => {
    if (!API_ENABLED) return posts.filter((p) => p.savedByMe);
    const byId = new Map(posts.map((p) => [p.id, p]));
    return loader.items.map((id) => byId.get(id)).filter((p): p is Post => !!p && !!p.savedByMe);
  }, [posts, loader.items]);
  return { data, ...loader };
}

/** API: GET /users/me/blocks (page); unblock with `useSocialStore.getState().unblock(id)`. Mock: local list. */
export function useBlockedUsers() {
  const blocked = useSocialStore((s) => s.blocked);
  const loader = usePagedLoader<string>(async (page) => {
    const r = await usersApi.blocks({ page: (page as number) ?? 1, limit: PAGE });
    const ids = ingestUsers(r.data).map((u) => u.id);
    useSocialStore.setState((s) => ({ blocked: [...s.blocked.filter((x) => !ids.includes(x)), ...ids] }));
    return { items: ids, next: nextPage(r.pagination) };
  }, []);
  const ids = useMemo(() => (API_ENABLED ? loader.items.filter((x) => blocked.includes(x)) : blocked), [blocked, loader.items]);
  return { ids, ...loader };
}

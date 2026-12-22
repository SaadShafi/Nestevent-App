import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { API_ENABLED } from '@/api/config';
import {
  mapConversation,
  mapMessage,
  mapNotification,
  messagePreview,
  uploadChatAttachment,
  type AppNotification,
  type ChatConversation,
  type ChatMessage,
} from '@/api/ext/guest';
import { getSelfId, ownId } from '@/api/mappers';
import { emitRealtime, isRealtimeConnected, onRealtime, onRealtimeStatus } from '@/api/realtime';
import { messagingApi, notificationsApi } from '@/api/services/social';
import { currentTokens, onTokensChange } from '@/api/session';
import type { ConversationDto, MessageDto, NotificationDto } from '@/api/types';
import { CONVERSATIONS, MESSAGES, NOTIFICATIONS } from '@/data/mock';
import type { Attachment, Message } from '@/data/types';
import { uid } from '@/lib/format';
import { zustandStorage } from '@/lib/storage';

export type { AppNotification, ChatConversation, ChatMessage };

/** Placeholder id while POST /conversations (get-or-create) runs for a user: `new-<userId>`. */
const PENDING_PREFIX = 'new-';
export const isPendingConversation = (id: string | undefined) => !!id?.startsWith(PENDING_PREFIX);

type ChatState = {
  conversations: ChatConversation[];
  messages: ChatMessage[];
  notifications: AppNotification[];
  /** API mode: server unread notification count (badges). Mock mode derives it from `notifications`. */
  notificationsUnread: number;

  /** Mock: appends locally (+ simulated reply). API: optimistic send, uploads attachments, then socket / REST. */
  sendMessage: (conversationId: string, text: string, attachments?: Attachment[]) => Promise<void>;
  /** API: re-send a failed optimistic message. */
  retryMessage: (clientId: string) => Promise<void>;
  /** API: DELETE /conversations/messages/:id (own messages only). */
  deleteMessage: (messageId: string) => Promise<void>;
  markRead: (conversationId: string) => void;
  /**
   * Returns the conversation id to open. API mode: a known conversation's id, otherwise a `new-<userId>`
   * placeholder that the chat screen resolves with `resolveConversation`.
   */
  openConversationWith: (userId: string) => string;
  /** API: POST /conversations { participantId } (get-or-create). Resolves to the real conversation id. */
  resolveConversation: (pendingId: string) => Promise<string>;
  /** API: first page (or a refresh) of the conversation list. */
  loadConversations: () => Promise<void>;
  /** API: newest page of a thread, or the next older page with `older`. Resolves to whether more exist. */
  loadMessages: (conversationId: string, older?: boolean) => Promise<boolean>;
  /** API: send typing on / off over the socket (no-op without a socket). */
  setTyping: (conversationId: string, isTyping: boolean) => void;
  /** The thread on screen: joins its socket room, and new messages there are marked read right away. */
  setActiveConversation: (conversationId: string | null) => void;

  /** API: first page / next page of notifications. Resolves to whether more exist. */
  loadNotifications: (more?: boolean) => Promise<boolean>;
  refreshUnreadCounts: () => Promise<void>;
  markAllNotificationsRead: () => void;
  markNotificationRead: (id: string) => void;
  unreadCount: () => number;
};

const REPLIES = ["Sounds good!", "Let me check and get back to you.", "Haha yes 😄", "See you there!", "Can't wait 🔥"];

// ---------- API-mode bookkeeping (not persisted) ----------
let activeConversation: string | null = null;
const messageCursors = new Map<string, string | null>();
let notificationCursor: string | null = null;
const pendingResolves = new Map<string, Promise<string>>();
const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Optimistic messages waiting to be re-sent: clientId → payload. */
const unsent = new Map<string, { conversationId: string; text: string; attachments: Attachment[] }>();

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => {
      /** Insert or replace a server message (matched by id, then by clientId of an optimistic copy). */
      const upsertMessage = (m: ChatMessage) =>
        set((s) => {
          const idx = s.messages.findIndex((x) => x.id === m.id || (!!m.clientId && x.clientId === m.clientId));
          if (idx === -1) return { messages: [...s.messages, m] };
          const next = [...s.messages];
          next[idx] = m;
          return { messages: next };
        });

      const touchConversation = (conversationId: string, preview: string, at: string) =>
        set((s) => ({ conversations: s.conversations.map((c) => (c.id === conversationId ? { ...c, lastMessage: preview, lastAt: at } : c)) }));

      const deliver = async (clientId: string) => {
        const job = unsent.get(clientId);
        if (!job) return;
        set((s) => ({ messages: s.messages.map((m) => (m.clientId === clientId ? { ...m, status: 'sending' } : m)) }));
        try {
          const attachments = await Promise.all(job.attachments.map(uploadChatAttachment));
          const body = { text: job.text || undefined, attachments: attachments.length ? attachments : undefined, clientId };
          let dto: MessageDto;
          if (isRealtimeConnected() && !attachments.length) {
            try {
              dto = await emitRealtime<MessageDto>('message:send', { conversationId: job.conversationId, ...body });
            } catch {
              // Socket hiccup: the same clientId makes the REST retry idempotent.
              dto = await messagingApi.send(job.conversationId, body);
            }
          } else {
            dto = await messagingApi.send(job.conversationId, body);
          }
          unsent.delete(clientId);
          upsertMessage({ ...mapMessage(dto), clientId });
        } catch (e) {
          set((s) => ({ messages: s.messages.map((m) => (m.clientId === clientId ? { ...m, status: 'failed' } : m)) }));
          throw e;
        }
      };

      return {
        conversations: API_ENABLED ? [] : CONVERSATIONS,
        messages: API_ENABLED ? [] : MESSAGES,
        notifications: API_ENABLED ? [] : NOTIFICATIONS,
        notificationsUnread: 0,

        sendMessage: async (conversationId, text, attachments = []) => {
          const now = new Date().toISOString();
          const preview = text || attachmentsPreview(attachments);
          if (API_ENABLED) {
            const clientId = uid('c');
            const optimistic: ChatMessage = {
              id: clientId,
              clientId,
              conversationId,
              senderId: 'me',
              text,
              at: now,
              read: false,
              attachments: attachments.length ? attachments : undefined,
              status: 'sending',
            };
            set((s) => ({ messages: [...s.messages, optimistic] }));
            touchConversation(conversationId, preview, now);
            unsent.set(clientId, { conversationId, text, attachments });
            await deliver(clientId);
            return;
          }
          const m: Message = { id: uid('m'), conversationId, senderId: 'me', text, at: now, read: true, attachments: attachments.length ? attachments : undefined };
          set((s) => ({
            messages: [...s.messages, m],
            conversations: s.conversations.map((c) => (c.id === conversationId ? { ...c, lastMessage: preview, lastAt: now } : c)),
          }));
          // Simulated reply so the chat feels alive.
          const conv = get().conversations.find((c) => c.id === conversationId);
          if (conv) {
            setTimeout(() => {
              const reply = REPLIES[Math.floor(Math.random() * REPLIES.length)];
              const at = new Date().toISOString();
              set((s) => ({
                messages: [...s.messages, { id: uid('m'), conversationId, senderId: conv.participantId, text: reply, at, read: true }],
                conversations: s.conversations.map((c) => (c.id === conversationId ? { ...c, lastMessage: reply, lastAt: at } : c)),
              }));
            }, 1200);
          }
        },

        retryMessage: (clientId) => deliver(clientId),

        deleteMessage: async (messageId) => {
          const msg = get().messages.find((m) => m.id === messageId);
          if (!msg) return;
          if (msg.status === 'failed' && msg.clientId) {
            unsent.delete(msg.clientId);
          } else if (API_ENABLED) {
            await messagingApi.deleteMessage(messageId);
          }
          set((s) => ({ messages: s.messages.filter((m) => m.id !== messageId) }));
        },

        markRead: (conversationId) => {
          set((s) => ({ conversations: s.conversations.map((c) => (c.id === conversationId ? { ...c, unread: 0 } : c)) }));
          if (!API_ENABLED || isPendingConversation(conversationId)) return;
          const viaRest = () => messagingApi.markRead(conversationId).catch(() => undefined);
          if (isRealtimeConnected()) emitRealtime('message:read', { conversationId }).catch(viaRest);
          else void viaRest();
        },

        openConversationWith: (userId) => {
          const existing = get().conversations.find((c) => c.participantId === userId);
          if (existing) return existing.id;
          if (API_ENABLED) return `${PENDING_PREFIX}${userId}`;
          const id = uid('cv');
          set((s) => ({
            conversations: [{ id, participantId: userId, lastMessage: '', lastAt: new Date().toISOString(), unread: 0 }, ...s.conversations],
          }));
          return id;
        },

        resolveConversation: (pendingId) => {
          if (!isPendingConversation(pendingId)) return Promise.resolve(pendingId);
          const userId = pendingId.slice(PENDING_PREFIX.length);
          const known = get().conversations.find((c) => c.participantId === userId);
          if (known) return Promise.resolve(known.id);
          let p = pendingResolves.get(userId);
          if (!p) {
            // `me` is an alias of the signed-in account — the API needs the real id.
            const participantId = userId === 'me' ? (getSelfId() ?? userId) : userId;
            p = messagingApi
              .open(participantId)
              .then((dto) => {
                const conv = mapConversation(dto);
                set((s) => ({ conversations: [conv, ...s.conversations.filter((c) => c.id !== conv.id)] }));
                return conv.id;
              })
              .finally(() => pendingResolves.delete(userId));
            pendingResolves.set(userId, p);
          }
          return p;
        },

        loadConversations: async () => {
          if (!API_ENABLED) return;
          const all: ConversationDto[] = [];
          let cursor: string | undefined;
          // Inbox lists are short; follow the cursor a few pages so search covers everyone.
          for (let i = 0; i < 5; i++) {
            const r = await messagingApi.conversations({ cursor, limit: 50 });
            all.push(...r.data);
            if (!r.pagination.nextCursor) break;
            cursor = String(r.pagination.nextCursor);
          }
          const typing = new Set(get().conversations.filter((c) => c.typing).map((c) => c.id));
          set({ conversations: all.map(mapConversation).map((c) => ({ ...c, typing: typing.has(c.id) })) });
        },

        loadMessages: async (conversationId, older = false) => {
          if (!API_ENABLED || isPendingConversation(conversationId)) return false;
          const cursor = older ? messageCursors.get(conversationId) : undefined;
          if (older && !cursor) return false;
          const r = await messagingApi.messages(conversationId, { cursor: cursor ?? undefined, limit: 30 });
          const next = r.pagination.nextCursor ? String(r.pagination.nextCursor) : null;
          if (older || !messageCursors.has(conversationId)) messageCursors.set(conversationId, next);
          const incoming = r.data.map(mapMessage);
          set((s) => {
            const ids = new Set(incoming.map((m) => m.id));
            const clientIds = new Set(incoming.map((m) => m.clientId).filter(Boolean));
            // Keep optimistic messages still in flight; server copies replace their optimistic twins.
            const kept = s.messages.filter((m) => !ids.has(m.id) && !(m.clientId && clientIds.has(m.clientId) && m.id === m.clientId));
            return { messages: [...kept, ...incoming] };
          });
          return !!next;
        },

        setTyping: (conversationId, isTyping) => {
          if (!API_ENABLED || !isRealtimeConnected() || isPendingConversation(conversationId)) return;
          emitRealtime('typing', { conversationId, isTyping }).catch(() => undefined);
        },

        setActiveConversation: (conversationId) => {
          const prev = activeConversation;
          activeConversation = conversationId;
          if (!API_ENABLED || !isRealtimeConnected()) return;
          if (prev && prev !== conversationId && !isPendingConversation(prev)) emitRealtime('conversation:leave', { conversationId: prev }).catch(() => undefined);
          if (conversationId && !isPendingConversation(conversationId)) emitRealtime('conversation:join', { conversationId }).catch(() => undefined);
        },

        loadNotifications: async (more = false) => {
          if (!API_ENABLED) return false;
          if (more && !notificationCursor) return false;
          const r = await notificationsApi.list({ cursor: more ? (notificationCursor ?? undefined) : undefined, limit: 30 });
          notificationCursor = r.pagination.nextCursor ? String(r.pagination.nextCursor) : null;
          const page = r.data.map(mapNotification);
          set((s) => {
            if (!more) return { notifications: page, ...(r.pagination.unreadCount != null ? { notificationsUnread: r.pagination.unreadCount } : {}) };
            const ids = new Set(s.notifications.map((n) => n.id));
            return { notifications: [...s.notifications, ...page.filter((n) => !ids.has(n.id))] };
          });
          return !!notificationCursor;
        },

        refreshUnreadCounts: async () => {
          if (!API_ENABLED || !currentTokens()) return;
          const [n] = await Promise.allSettled([notificationsApi.unreadCount(), get().loadConversations()]);
          if (n.status === 'fulfilled') set({ notificationsUnread: n.value.unread });
        },

        markAllNotificationsRead: () => {
          const before = get().notifications;
          const unreadBefore = get().notificationsUnread;
          set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })), notificationsUnread: 0 }));
          if (API_ENABLED) notificationsApi.readAll().catch(() => set({ notifications: before, notificationsUnread: unreadBefore }));
        },
        markNotificationRead: (id) => {
          const wasUnread = get().notifications.some((n) => n.id === id && !n.read);
          set((s) => ({
            notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
            notificationsUnread: wasUnread ? Math.max(0, s.notificationsUnread - 1) : s.notificationsUnread,
          }));
          if (API_ENABLED && wasUnread) notificationsApi.read(id).catch(() => undefined);
        },
        unreadCount: () => (API_ENABLED ? get().notificationsUnread : get().notifications.filter((n) => !n.read).length),
      };
    },
    {
      // API mode keeps server data in memory only (and never reads the mock data persisted by older builds).
      name: API_ENABLED ? 'nest.chat.api' : 'nest.chat',
      storage: zustandStorage,
      partialize: (s) => (API_ENABLED ? ({} as ChatState) : s),
    },
  ),
);

/** Whether the bell should show a dot: the server count in API mode, local unread items in mock mode. */
export const selectHasUnreadNotifications = (s: ChatState) => (API_ENABLED ? s.notificationsUnread > 0 || s.notifications.some((n) => !n.read) : s.notifications.some((n) => !n.read));

// ---------- Realtime (API mode) ----------
if (API_ENABLED) {
  const store = useChatStore;

  onRealtime<MessageDto>('message:new', (dto) => {
    const m = mapMessage(dto);
    const s = store.getState();
    const idx = s.messages.findIndex((x) => x.id === m.id || (!!m.clientId && x.clientId === m.clientId));
    store.setState({ messages: idx === -1 ? [...s.messages, m] : s.messages.map((x, i) => (i === idx ? { ...m, clientId: x.clientId ?? m.clientId } : x)) });
    if (m.senderId !== 'me' && activeConversation === m.conversationId) s.markRead(m.conversationId);
    if (m.senderId !== 'me') {
      // The sender stopped typing once the message lands.
      store.setState((st) => ({ conversations: st.conversations.map((c) => (c.id === m.conversationId ? { ...c, typing: false } : c)) }));
    }
  });

  type ConversationUpdate = { conversationId: string; lastMessage?: { text?: string; senderId?: string; at?: string; attachmentKind?: string }; from?: string; unread?: number };
  onRealtime<ConversationUpdate>('conversation:updated', (p) => {
    const s = store.getState();
    const conv = s.conversations.find((c) => c.id === p.conversationId);
    if (!conv) {
      void s.loadConversations().catch(() => undefined);
      return;
    }
    const sender = p.lastMessage?.senderId ?? p.from;
    const fromOther = !!sender && ownId(sender) !== 'me';
    store.setState((st) => ({
      conversations: st.conversations.map((c) =>
        c.id === p.conversationId
          ? {
              ...c,
              lastMessage: messagePreview(p.lastMessage) || c.lastMessage || '📎 Attachment',
              lastAt: p.lastMessage?.at ?? new Date().toISOString(),
              // X14: the server's count for this conversation when sent; the open thread stays read.
              unread: activeConversation === c.id ? c.unread : (p.unread ?? (fromOther ? c.unread + 1 : c.unread)),
            }
          : c,
      ),
    }));
  });

  onRealtime<{ conversationId: string; readerId: string; readAt?: string }>('message:read', (p) => {
    if (ownId(p.readerId) === 'me') return;
    store.setState((s) => ({
      messages: s.messages.map((m) => (m.conversationId === p.conversationId && m.senderId === 'me' && !m.read ? { ...m, read: true } : m)),
    }));
  });

  onRealtime<{ conversationId: string; userId: string; isTyping: boolean }>('typing', (p) => {
    if (ownId(p.userId) === 'me') return;
    const set = (typing: boolean) =>
      store.setState((s) => ({ conversations: s.conversations.map((c) => (c.id === p.conversationId ? { ...c, typing } : c)) }));
    set(p.isTyping);
    clearTimeout(typingTimers.get(p.conversationId));
    // A lost "stopped typing" event must not leave "typing…" on screen forever.
    if (p.isTyping) typingTimers.set(p.conversationId, setTimeout(() => set(false), 6000));
  });

  onRealtime<{ userId: string; online: boolean }>('presence:update', (p) => {
    const uidLocal = ownId(p.userId);
    store.setState((s) => ({
      conversations: s.conversations.map((c) => (c.participantId === uidLocal && c.participant ? { ...c, participant: { ...c.participant, online: p.online } } : c)),
    }));
  });

  onRealtime<NotificationDto>('notification:new', (dto) => {
    const n = mapNotification(dto);
    store.setState((s) => (s.notifications.some((x) => x.id === n.id) ? s : { notifications: [n, ...s.notifications], notificationsUnread: s.notificationsUnread + (n.read ? 0 : 1) }));
  });

  onRealtime<{ unread: number }>('notification:unread-count', (p) => {
    if (typeof p?.unread === 'number') store.setState({ notificationsUnread: p.unread });
  });

  onRealtimeStatus((connected) => {
    if (!connected) return;
    // (Re)connected: rejoin the open thread and catch up on anything missed while offline.
    if (activeConversation && !isPendingConversation(activeConversation)) {
      emitRealtime('conversation:join', { conversationId: activeConversation }).catch(() => undefined);
      void store.getState().loadMessages(activeConversation).catch(() => undefined);
    }
    void store.getState().refreshUnreadCounts().catch(() => undefined);
  });

  onTokensChange((t) => {
    if (t) return;
    // Signed out: drop the previous account's inbox.
    activeConversation = null;
    messageCursors.clear();
    notificationCursor = null;
    unsent.clear();
    store.setState({ conversations: [], messages: [], notifications: [], notificationsUnread: 0 });
  });
}

/** "📷 Photo" / "📷 3 Photos" / "🎥 Video" / "📎 report.pdf" — conversation list preview for attachments. */
export function attachmentsPreview(list: Attachment[]) {
  if (!list.length) return '';
  const media = list.filter((a) => a.kind !== 'file');
  if (media.length === list.length) {
    const videos = media.filter((a) => a.kind === 'video').length;
    if (media.length === 1) return videos ? '🎥 Video' : '📷 Photo';
    return videos === media.length ? `🎥 ${media.length} Videos` : videos ? `📷 ${media.length} Media` : `📷 ${media.length} Photos`;
  }
  return list.length === 1 ? `📎 ${list[0]!.name ?? 'File'}` : `📎 ${list.length} Files`;
}

/** All attachments of a message, including the legacy single `attachment`. */
export function messageAttachments(m: Message): Attachment[] {
  if (m.attachments?.length) return m.attachments;
  return m.attachment ? [m.attachment] : [];
}

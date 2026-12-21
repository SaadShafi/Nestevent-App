import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { API_ENABLED, errorMessage, isRealtimeConnected } from '@/api';
import { canPickDocuments, captureAttachment, MAX_MEDIA_PER_MESSAGE, pickDocumentAttachments, pickMediaAttachments } from '@/components/AttachmentPicker';
import { AppText, Avatar, BottomSheet, Button, ConfirmDialog, EmptyState, Icon, IconButton, KeyboardAvoider, Screen, useToast } from '@/components/ui';
import type { Attachment } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { isPendingConversation, useChatStore, type ChatMessage } from '@/store';
import { colors, radius } from '@/theme';

import { ChatInput } from '../components/ChatInput';
import { MessageBubble } from '../components/MessageBubble';
import { isSameDay, participantOf } from '../utils';

/** Without a socket, poll the open thread this often (ms). */
const POLL_MS = 5000;

/** 1:1 chat thread (inverted list, "Today" separator, scroll-to-latest FAB, input bar). */
export function ChatScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const conversation = useChatStore((s) => s.conversations.find((c) => c.id === id));
  const allMessages = useChatStore((s) => s.messages);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const markRead = useChatStore((s) => s.markRead);
  const loadMessages = useChatStore((s) => s.loadMessages);
  const resolveConversation = useChatStore((s) => s.resolveConversation);
  const setActiveConversation = useChatStore((s) => s.setActiveConversation);
  const setTyping = useChatStore((s) => s.setTyping);
  const retryMessage = useChatStore((s) => s.retryMessage);
  const deleteMessage = useChatStore((s) => s.deleteMessage);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [staged, setStaged] = useState<Attachment[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const toast = useToast();
  // API mode: thread loading state, older-page cursor, delete confirmation.
  const pending = isPendingConversation(id);
  const [loading, setLoading] = useState(API_ENABLED);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [toDelete, setToDelete] = useState<ChatMessage | null>(null);

  const participant = conversation ? participantOf(conversation) : null;

  // Opened from a profile / organization: get-or-create the 1:1 conversation, then swap in the real id.
  const resolve = useCallback(() => {
    if (!id || !pending) return;
    setLoadError(null);
    setLoading(true);
    resolveConversation(id)
      .then((realId) => router.setParams({ id: realId }))
      .catch((e) => {
        setLoading(false);
        setLoadError(errorMessage(e, 'Could not start this conversation'));
      });
  }, [id, pending, resolveConversation, router]);
  useEffect(resolve, [resolve]);

  const loadLatest = useCallback(async () => {
    if (!API_ENABLED || !id || pending) return;
    try {
      const more = await loadMessages(id);
      setHasOlder(more);
      setLoadError(null);
    } catch (e) {
      setLoadError(errorMessage(e, 'Could not load messages'));
    } finally {
      setLoading(false);
    }
  }, [id, pending, loadMessages]);

  useEffect(() => {
    if (!id || pending) return;
    setActiveConversation(id);
    void loadLatest();
    // Fallback when the socket is down: poll the thread (realtime pushes messages otherwise).
    const timer = API_ENABLED ? setInterval(() => !isRealtimeConnected() && void loadLatest(), POLL_MS) : undefined;
    return () => {
      if (timer) clearInterval(timer);
      setTyping(id, false);
      setActiveConversation(null);
    };
  }, [id, pending, loadLatest, setActiveConversation, setTyping]);

  const loadOlder = async () => {
    if (!API_ENABLED || !id || !hasOlder || loadingOlder) return;
    setLoadingOlder(true);
    try {
      setHasOlder(await loadMessages(id, true));
    } catch (e) {
      toast(errorMessage(e, 'Could not load older messages'), 'error');
    } finally {
      setLoadingOlder(false);
    }
  };

  const messages = useMemo(
    () =>
      allMessages
        .filter((m) => m.conversationId === id)
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()),
    [allMessages, id],
  );

  useEffect(() => {
    if (id && !pending) markRead(id);
  }, [id, pending, markRead]);

  const send = (text: string, attachments: Attachment[]) => {
    if (!id || pending || (!text && !attachments.length)) return;
    setTyping(id, false);
    sendMessage(id, text, attachments).catch((e) => {
      haptic.error();
      toast(errorMessage(e, 'Message not sent. Tap it to retry.'), 'error');
    });
    setStaged([]);
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  };

  const retry = (m: ChatMessage) => {
    if (!m.clientId) return;
    haptic.light();
    retryMessage(m.clientId).catch((e) => toast(errorMessage(e, 'Message not sent'), 'error'));
  };

  const confirmDelete = async () => {
    const m = toDelete;
    setToDelete(null);
    if (!m) return;
    try {
      await deleteMessage(m.id);
      haptic.success();
    } catch (e) {
      haptic.error();
      toast(errorMessage(e, 'Could not delete the message'), 'error');
    }
  };

  const attach = () => {
    haptic.light();
    setAttachOpen(true);
  };

  /**
   * Close the Share sheet first and only then open the system picker: iOS silently refuses to present the
   * document / photo picker while the sheet's modal is still animating away (the old "nothing happens" bug).
   */
  const pick = (fn: () => Promise<Attachment[] | Attachment | null>, delay = 450) => {
    setAttachOpen(false);
    setTimeout(async () => {
      try {
        const res = await fn();
        const picked = Array.isArray(res) ? res : res ? [res] : [];
        if (!picked.length) return;
        haptic.selection();
        setStaged((cur) => {
          const next = [...cur, ...picked];
          if (next.length > MAX_MEDIA_PER_MESSAGE) toast(`You can send up to ${MAX_MEDIA_PER_MESSAGE} items at once`, 'info');
          return next.slice(0, MAX_MEDIA_PER_MESSAGE);
        });
      } catch {
        toast('Could not open the picker', 'error');
      }
    }, delay);
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const away = e.nativeEvent.contentOffset.y > 160;
    if (away !== awayFromBottom) setAwayFromBottom(away);
  };

  const oldest = messages[messages.length - 1];
  const separatorLabel = !oldest || isSameDay(oldest.at, new Date()) ? 'Today' : 'Earlier';

  return (
    <Screen padded={false}>
      <View style={styles.padded}>
        {/* Profile photo + name (tap opens the profile), back on the left, info on the right. */}
        <View style={styles.headerRow}>
          <IconButton name="chevron-back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} accessibilityLabel="Go back" />
          {participant ? (
            <Pressable
              onPress={() => router.push({ pathname: '/user/[id]', params: { id: participant.id } })}
              style={styles.who}
              accessibilityRole="button"
              accessibilityLabel={`View ${participant.displayName}'s profile`}>
              <Avatar uri={participant.avatar} size={42} />
              <View style={styles.whoText}>
                <AppText variant="h3" numberOfLines={1}>
                  {participant.displayName}
                </AppText>
                <AppText variant="caption" color={conversation?.typing ? colors.primary : colors.textSecondary} numberOfLines={1}>
                  {conversation?.typing ? 'typing…' : participant.online ? 'Online' : 'Tap to view profile'}
                </AppText>
              </View>
            </Pressable>
          ) : (
            <AppText variant="h3" style={styles.who}>
              Chat
            </AppText>
          )}
          {participant ? (
            <IconButton
              name="information-circle"
              onPress={() => router.push({ pathname: '/user/[id]', params: { id: participant.id } })}
              accessibilityLabel="View profile"
            />
          ) : null}
        </View>
      </View>
      {/* Only the input bar's safe-area padding tucks under the keyboard; the usual 12pt gap stays. */}
      <KeyboardAvoider style={styles.flex} bottomOffset={Math.max(insets.bottom, 12) - 12}>
        <View style={styles.flex}>
          <FlatList
            ref={listRef}
            data={messages}
            inverted
            keyExtractor={(m) => m.id}
            renderItem={({ item }) => (
              <MessageBubble
                message={item}
                sender={participant ? { name: participant.displayName, avatar: participant.avatar } : undefined}
                onRetry={item.status === 'failed' ? () => retry(item) : undefined}
                onLongPress={API_ENABLED && item.senderId === 'me' && item.status !== 'sending' ? () => setToDelete(item) : undefined}
              />
            )}
            onEndReached={() => void loadOlder()}
            onEndReachedThreshold={0.3}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            onScroll={onScroll}
            scrollEventThrottle={32}
            ListFooterComponent={
              loadingOlder ? (
                <ActivityIndicator color={colors.primary} style={styles.older} />
              ) : (
              <View style={styles.dateWrap}>
                <View style={styles.datePill}>
                  <AppText variant="caption">{separatorLabel}</AppText>
                </View>
              </View>
              )
            }
            ListEmptyComponent={
              loading ? (
                <View style={styles.empty}>
                  <ActivityIndicator color={colors.primary} />
                </View>
              ) : loadError ? (
                <View style={[styles.empty, styles.errorBox]}>
                  <EmptyState icon="cloud-offline-outline" title="Couldn't load this chat" message={loadError} />
                  <Button title="Try Again" variant="white" fullWidth={false} onPress={() => (pending ? resolve() : void loadLatest())} />
                </View>
              ) : (
                <View style={styles.empty}>
                  <AppText variant="caption" muted center>
                    Say hello to {participant?.firstName ?? 'them'} 👋
                  </AppText>
                </View>
              )
            }
          />
          {awayFromBottom ? (
            <Pressable
              onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
              style={({ pressed }) => [styles.fab, pressed && styles.pressed]}
              accessibilityLabel="Scroll to latest">
              <Icon name="chevron-down" size={22} color={colors.white} />
            </Pressable>
          ) : null}
        </View>
        <ChatInput
          onSend={send}
          onAttach={attach}
          pending={staged}
          onRemovePending={(i) => setStaged((cur) => cur.filter((_, j) => j !== i))}
          // No sheet is open here, so the library opens straight away; only the remaining slots can be picked.
          onAddMore={() => pick(() => pickMediaAttachments(MAX_MEDIA_PER_MESSAGE - staged.length), 0)}
          canAddMore={staged.length < MAX_MEDIA_PER_MESSAGE}
          onTypingChange={id && !pending ? (typing) => setTyping(id, typing) : undefined}
          disabled={pending}
          bottomInset={insets.bottom}
        />
      </KeyboardAvoider>
      <ConfirmDialog
        visible={!!toDelete}
        onClose={() => setToDelete(null)}
        placement="bottom"
        title="Delete message?"
        message="It will be removed for everyone in this chat."
        cancelLabel="Cancel"
        confirmLabel="Delete"
        onConfirm={() => void confirmDelete()}
      />
      <BottomSheet visible={attachOpen} onClose={() => setAttachOpen(false)} title="Share">
        {[
          { label: 'Photos & videos', hint: `From your library · up to ${MAX_MEDIA_PER_MESSAGE}`, icon: 'images-outline' as const, run: pickMediaAttachments },
          { label: 'Camera', hint: 'Take a photo', icon: 'camera-outline' as const, run: captureAttachment },
          {
            label: 'Document',
            hint: canPickDocuments() ? 'PDF, docs, zip…' : 'Needs a development build — opens your library in Expo Go',
            icon: 'document-text-outline' as const,
            run: pickDocumentAttachments,
          },
        ].map((o) => (
          <Pressable key={o.label} onPress={() => pick(o.run)} style={({ pressed }) => [styles.attachRow, pressed && styles.pressed]}>
            <View style={styles.attachIcon}>
              <Icon name={o.icon} size={22} color={colors.primary} />
            </View>
            <View style={styles.flex}>
              <AppText variant="title">{o.label}</AppText>
              <AppText variant="caption" secondary>
                {o.hint}
              </AppText>
            </View>
            <Icon name="chevron-forward" size={18} color={colors.textMuted} />
          </Pressable>
        ))}
      </BottomSheet>
    </Screen>
  );
}

export default ChatScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  padded: { paddingHorizontal: 16 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 56, marginBottom: 8 },
  who: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  whoText: { flexShrink: 1 },
  list: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8, flexGrow: 1, justifyContent: 'flex-end' },
  dateWrap: { alignItems: 'center', marginBottom: 16, marginTop: 4 },
  datePill: { backgroundColor: colors.surfaceHigh, paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.xs },
  empty: { paddingVertical: 24, transform: [{ scaleY: -1 }] },
  errorBox: { alignItems: 'center', gap: 8 },
  older: { marginVertical: 12 },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 12,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.8 },
  attachRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  attachIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
});

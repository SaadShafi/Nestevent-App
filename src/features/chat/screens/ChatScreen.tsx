import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canPickDocuments, captureAttachment, MAX_MEDIA_PER_MESSAGE, pickDocumentAttachments, pickMediaAttachments } from '@/components/AttachmentPicker';
import { AppText, Avatar, BottomSheet, Icon, IconButton, KeyboardAvoider, Screen, useToast } from '@/components/ui';
import { findUser } from '@/data/mock';
import type { Attachment, Message } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { useChatStore } from '@/store';
import { colors, radius } from '@/theme';

import { ChatInput } from '../components/ChatInput';
import { MessageBubble } from '../components/MessageBubble';
import { isSameDay } from '../utils';

/** 1:1 chat thread (inverted list, "Today" separator, scroll-to-latest FAB, input bar). */
export function ChatScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const conversation = useChatStore((s) => s.conversations.find((c) => c.id === id));
  const allMessages = useChatStore((s) => s.messages);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const markRead = useChatStore((s) => s.markRead);
  const listRef = useRef<FlatList<Message>>(null);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [pending, setPending] = useState<Attachment[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const toast = useToast();

  const participant = conversation ? findUser(conversation.participantId) : null;

  const messages = useMemo(
    () =>
      allMessages
        .filter((m) => m.conversationId === id)
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()),
    [allMessages, id],
  );

  useEffect(() => {
    if (id) markRead(id);
  }, [id, markRead]);

  const send = (text: string, attachments: Attachment[]) => {
    if (!id || (!text && !attachments.length)) return;
    sendMessage(id, text, attachments);
    setPending([]);
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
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
        setPending((cur) => {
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
                  {conversation?.typing ? 'typing…' : 'Tap to view profile'}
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
            renderItem={({ item }) => <MessageBubble message={item} />}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            onScroll={onScroll}
            scrollEventThrottle={32}
            ListFooterComponent={
              <View style={styles.dateWrap}>
                <View style={styles.datePill}>
                  <AppText variant="caption">{separatorLabel}</AppText>
                </View>
              </View>
            }
            ListEmptyComponent={
              <View style={styles.empty}>
                <AppText variant="caption" muted center>
                  Say hello to {participant?.firstName ?? 'them'} 👋
                </AppText>
              </View>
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
          pending={pending}
          onRemovePending={(i) => setPending((cur) => cur.filter((_, j) => j !== i))}
          // No sheet is open here, so the library opens straight away; only the remaining slots can be picked.
          onAddMore={() => pick(() => pickMediaAttachments(MAX_MEDIA_PER_MESSAGE - pending.length), 0)}
          canAddMore={pending.length < MAX_MEDIA_PER_MESSAGE}
          bottomInset={insets.bottom}
        />
      </KeyboardAvoider>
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

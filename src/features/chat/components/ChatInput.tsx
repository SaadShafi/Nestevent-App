import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { formatBytes } from '@/components/AttachmentPicker';
import { EmojiPickerSheet } from '@/components/EmojiPicker';
import { AppText, Icon } from '@/components/ui';
import type { Attachment } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { colors, fonts, radius } from '@/theme';

type Props = {
  onSend: (text: string, attachments: Attachment[]) => void;
  onAttach: () => void;
  /** Attachments staged for the next message (thumbnail strip above the input). */
  pending?: Attachment[];
  onRemovePending?: (index: number) => void;
  /** "+ Add more": pick more photos / videos into the staged set (hidden once the limit is reached). */
  onAddMore?: () => void;
  canAddMore?: boolean;
  bottomInset?: number;
  /** Typing indicator: true on the first keystroke, false after a short pause or once sent. */
  onTypingChange?: (typing: boolean) => void;
  /** E.g. while the conversation is still being created. */
  disabled?: boolean;
};

const TYPING_IDLE_MS = 3000;

/** Pill "Type a message ..." input with emoji + attach icons, a strip of staged attachments and an orange send button. */
export function ChatInput({ onSend, onAttach, pending = [], onRemovePending, onAddMore, canAddMore = true, bottomInset = 0, onTypingChange, disabled }: Props) {
  const [text, setText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const addEmoji = useCallback((emoji: string) => setText((t) => `${t}${emoji}`), []);
  const canSend = !disabled && (text.trim().length > 0 || pending.length > 0);
  const typing = useRef(false);
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const typingCb = useRef(onTypingChange);
  typingCb.current = onTypingChange;

  const stopTyping = () => {
    clearTimeout(idle.current);
    if (typing.current) {
      typing.current = false;
      typingCb.current?.(false);
    }
  };
  useEffect(() => stopTyping, []);

  const onChange = (t: string) => {
    setText(t);
    if (!typingCb.current) return;
    if (!t) return stopTyping();
    if (!typing.current) {
      typing.current = true;
      typingCb.current(true);
    }
    clearTimeout(idle.current);
    idle.current = setTimeout(stopTyping, TYPING_IDLE_MS);
  };

  const send = () => {
    if (!canSend) return;
    haptic.light();
    stopTyping();
    onSend(text.trim(), pending);
    setText('');
  };

  return (
    <View style={[styles.wrap, { paddingBottom: Math.max(bottomInset, 12) }]}>
      {pending.length ? (
        <View style={styles.pending}>
          <View style={styles.pendingHead}>
            <AppText variant="caption" secondary>
              {pending.length === 1 ? (pending[0]!.kind === 'file' ? formatBytes(pending[0]!.size) || '1 file' : '1 item') : `${pending.length} items`}
            </AppText>
            {onAddMore && canAddMore ? (
              <Pressable onPress={onAddMore} hitSlop={8} accessibilityRole="button" accessibilityLabel="Add more photos or videos" style={styles.addMore}>
                <Icon name="add" size={16} color={colors.primary} />
                <AppText variant="label" color={colors.primary}>
                  Add more
                </AppText>
              </Pressable>
            ) : null}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} keyboardShouldPersistTaps="handled">
            {pending.map((a, i) => (
              <View key={`${a.uri}-${i}`} style={styles.thumbWrap}>
                {a.kind === 'file' ? (
                  <View style={[styles.thumb, styles.fileThumb]}>
                    <Icon name="document-text" size={20} color={colors.white} />
                    <AppText variant="caption" numberOfLines={1} style={styles.fileName}>
                      {a.name ?? 'File'}
                    </AppText>
                  </View>
                ) : (
                  <Image source={{ uri: a.uri }} style={styles.thumb} contentFit="cover" />
                )}
                {a.kind === 'video' ? (
                  <View style={styles.videoBadge}>
                    <Icon name="videocam" size={12} color={colors.white} />
                  </View>
                ) : null}
                <Pressable onPress={() => onRemovePending?.(i)} hitSlop={8} style={styles.remove} accessibilityLabel={`Remove ${a.name ?? 'attachment'}`}>
                  <Icon name="close" size={12} color={colors.white} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        </View>
      ) : null}
      <View style={styles.row}>
        <View style={styles.field}>
          <TextInput
            value={text}
            onChangeText={onChange}
            placeholder="Type a message ..."
            placeholderTextColor={colors.placeholder}
            selectionColor={colors.primary}
            style={styles.input}
            returnKeyType="send"
            onSubmitEditing={send}
            submitBehavior="submit"
          />
          <Pressable
            hitSlop={8}
            onPress={() => {
              Keyboard.dismiss();
              setEmojiOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Add emoji">
            <Icon name="happy-outline" size={22} color={colors.text} />
          </Pressable>
          <Pressable hitSlop={8} onPress={onAttach} disabled={disabled} accessibilityLabel="Attach file">
            <Icon name="attach" size={22} color={colors.text} />
          </Pressable>
        </View>
        <Pressable
          onPress={send}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityLabel="Send"
          style={({ pressed }) => [styles.send, !canSend && styles.sendDisabled, pressed && styles.pressed]}>
          <Icon name="paper-plane" size={22} color={colors.white} />
        </Pressable>
      </View>
      <EmojiPickerSheet visible={emojiOpen} onClose={() => setEmojiOpen(false)} onPick={addEmoji} preview={text} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { paddingHorizontal: 16, paddingTop: 10, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  field: {
    flex: 1,
    height: 54,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    gap: 12,
  },
  input: { flex: 1, color: colors.text, fontFamily: fonts.regular, fontSize: 15, height: '100%' },
  send: { width: 54, height: 54, borderRadius: 27, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  sendDisabled: { opacity: 0.6 },
  pressed: { opacity: 0.8 },
  pending: { backgroundColor: colors.surface, borderRadius: radius.md, paddingVertical: 8, gap: 6 },
  strip: { gap: 8, paddingHorizontal: 8 },
  thumbWrap: { paddingTop: 6, paddingRight: 6 },
  thumb: { width: 60, height: 60, borderRadius: 10, backgroundColor: colors.surfaceHigh },
  fileThumb: { backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, gap: 2 },
  fileName: { color: colors.white, fontSize: 9, lineHeight: 11 },
  videoBadge: { position: 'absolute', left: 4, bottom: 4, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 6, padding: 3 },
  remove: { position: 'absolute', top: 0, right: 0, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.black, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  pendingHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10 },
  addMore: { flexDirection: 'row', alignItems: 'center', gap: 2 },
});

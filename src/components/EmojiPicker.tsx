import { memo, useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View, type ListRenderItemInfo } from 'react-native';

import { AppText, BottomSheet } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

type EmojiCategory = { key: string; label: string; icon: string; emojis: string[] };

/** Static emoji set (no dependency): the common emojis grouped into a few categories. */
export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    key: 'smileys',
    label: 'Smileys',
    icon: '😀',
    emojis: [
      '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃', '😉', '😊', '😇', '🥰', '😍', '🤩',
      '😘', '😗', '😚', '😙', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🤐', '🤨',
      '😐', '😑', '😶', '😏', '😒', '🙄', '😬', '😌', '😔', '😪', '🤤', '😴', '😷', '🤒', '🤕', '🤢',
      '🤮', '🥵', '🥶', '🥴', '😵', '🤯', '🤠', '🥳', '😎', '🤓', '🧐', '😕', '😟', '🙁', '😮', '😯',
      '😲', '😳', '🥺', '😦', '😧', '😨', '😰', '😥', '😢', '😭', '😱', '😖', '😣', '😞', '😓', '😩',
      '😫', '🥱', '😤', '😡', '😠', '🤬', '😈', '👿', '💀', '💩', '🤡', '👻', '👽', '🤖', '😺', '😹',
    ],
  },
  {
    key: 'people',
    label: 'Gestures',
    icon: '👍',
    emojis: [
      '👍', '👎', '👌', '🤌', '✌️', '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '👇', '☝️', '✋', '🤚',
      '🖐️', '🖖', '👋', '👏', '🙌', '👐', '🤲', '🙏', '🤝', '💪', '🦾', '✍️', '💅', '🤳', '👀', '👁️',
      '👄', '💋', '🧠', '🫶', '🙋', '🙆', '🙅', '🤷', '🤦', '💃', '🕺', '👯', '🧍', '🏃', '🚶', '👑',
    ],
  },
  {
    key: 'hearts',
    label: 'Hearts',
    icon: '❤️',
    emojis: [
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖',
      '💘', '💝', '💟', '❤️‍🔥', '💯', '💢', '💥', '💫', '💦', '💨', '🔥', '✨', '⭐', '🌟', '⚡', '🌈',
    ],
  },
  {
    key: 'party',
    label: 'Party',
    icon: '🎉',
    emojis: [
      '🎉', '🎊', '🥳', '🎈', '🎁', '🎂', '🍾', '🥂', '🍻', '🍺', '🍷', '🍸', '🍹', '🎵', '🎶', '🎤',
      '🎧', '🎸', '🎹', '🥁', '🎺', '🎷', '🎻', '🪩', '🎟️', '🎫', '🎭', '🎬', '📸', '🎮', '🏆', '🥇',
      '⚽', '🏀', '🏈', '⚾', '🎾', '🏐', '🎳', '🏓', '🥊', '🏋️', '🚴', '🏄', '⛷️', '🎯', '🎲', '🧩',
    ],
  },
  {
    key: 'nature',
    label: 'Nature & Food',
    icon: '🌸',
    emojis: [
      '🐶', '🐱', '🐭', '🐰', '🦊', '🐻', '🐼', '🐨', '🐯', '🦁', '🐮', '🐷', '🐸', '🐵', '🐔', '🐧',
      '🦋', '🐝', '🌸', '🌹', '🌻', '🌺', '🌷', '🌴', '🍀', '🌙', '☀️', '⛅', '🌊', '❄️', '🍕', '🍔',
      '🍟', '🌭', '🌮', '🌯', '🍣', '🍜', '🍩', '🍪', '🍰', '🧁', '🍫', '🍿', '🍓', '🍉', '🍑', '☕',
    ],
  },
  {
    key: 'travel',
    label: 'Travel & Objects',
    icon: '✈️',
    emojis: [
      '✈️', '🚗', '🚕', '🚌', '🚇', '🚲', '🛵', '🚀', '🗺️', '📍', '🏖️', '🏝️', '🏔️', '🏙️', '🌃', '🎡',
      '🎢', '🏟️', '🏠', '⛺', '📱', '💻', '📷', '🎥', '💡', '🔑', '💰', '💳', '🛍️', '📅', '⏰', '📣',
    ],
  },
  {
    key: 'symbols',
    label: 'Symbols',
    icon: '✅',
    emojis: [
      '✅', '☑️', '✔️', '❌', '❎', '➕', '➖', '❓', '❗', '‼️', '⁉️', '⚠️', '🚫', '⛔', '🔴', '🟠',
      '🟡', '🟢', '🔵', '🟣', '⚫', '⚪', '🔶', '🔷', '🆗', '🆒', '🆕', '🆓', '🔝', '🔜', '♻️', '💤',
    ],
  },
];

const COLUMNS = 8;

const EmojiCell = memo(function EmojiCell({ emoji, onPick }: { emoji: string; onPick: (emoji: string) => void }) {
  return (
    <Pressable
      onPress={() => onPick(emoji)}
      style={({ pressed }) => [styles.cell, pressed && styles.cellPressed]}
      accessibilityRole="button"
      accessibilityLabel={`Insert ${emoji}`}>
      <AppText style={styles.emoji}>{emoji}</AppText>
    </Pressable>
  );
});

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Called for every emoji tapped; the sheet stays open so several can be added. */
  onPick: (emoji: string) => void;
  /** Current message text, previewed above the grid so the user sees what they're building. */
  preview?: string;
};

/**
 * Emoji picker bottom sheet: category tabs over a virtualized grid of emojis. Used by the comment composer and the
 * chat input (the emoji button used to insert a single hard-coded emoji).
 */
export function EmojiPickerSheet({ visible, onClose, onPick, preview }: Props) {
  const [category, setCategory] = useState(EMOJI_CATEGORIES[0].key);
  const current = EMOJI_CATEGORIES.find((c) => c.key === category) ?? EMOJI_CATEGORIES[0];

  const pick = useCallback(
    (emoji: string) => {
      haptic.selection();
      onPick(emoji);
    },
    [onPick],
  );
  const renderItem = useCallback(({ item }: ListRenderItemInfo<string>) => <EmojiCell emoji={item} onPick={pick} />, [pick]);

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Emoji" contentStyle={styles.content}>
      {preview !== undefined ? (
        <View style={styles.preview}>
          <AppText variant="body" numberOfLines={2} secondary={!preview}>
            {preview || 'Tap an emoji to add it'}
          </AppText>
        </View>
      ) : null}
      <View style={styles.tabs}>
        {EMOJI_CATEGORIES.map((c) => {
          const active = c.key === current.key;
          return (
            <Pressable
              key={c.key}
              onPress={() => {
                haptic.selection();
                setCategory(c.key);
              }}
              style={[styles.tab, active && styles.tabActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={c.label}>
              <AppText style={styles.tabEmoji}>{c.icon}</AppText>
            </Pressable>
          );
        })}
      </View>
      <AppText variant="captionMedium" secondary style={styles.label}>
        {current.label}
      </AppText>
      <FlatList
        key={current.key}
        data={current.emojis}
        keyExtractor={(e, i) => `${e}-${i}`}
        renderItem={renderItem}
        numColumns={COLUMNS}
        style={styles.grid}
        initialNumToRender={48}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 0 },
  preview: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 12 },
  tabs: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  tab: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  tabActive: { backgroundColor: colors.surfaceHigh },
  tabEmoji: { fontSize: 20, lineHeight: 24 },
  label: { marginBottom: 4 },
  grid: { height: 264 },
  cell: { width: `${100 / COLUMNS}%`, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md },
  cellPressed: { backgroundColor: colors.surface },
  emoji: { fontSize: 26, lineHeight: 32 },
});

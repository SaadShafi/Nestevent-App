import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Chip, Icon } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { colors, fonts, radius } from '@/theme';

type Props = {
  /** Collapsed chip label, e.g. "Add custom". */
  label?: string;
  placeholder?: string;
  /** Receives the trimmed value; the caller dedupes and selects it. */
  onAdd: (value: string) => void;
  maxLength?: number;
};

/** "+ Add custom" chip that expands in place into a pill text field (interests, org categories/types). */
export function AddCustomChip({ label = 'Add custom', placeholder = 'Type and press add', onAdd, maxLength = 30 }: Props) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');

  const close = () => {
    setValue('');
    setEditing(false);
  };

  const submit = () => {
    const v = value.trim().replace(/\s+/g, ' ');
    if (!v) {
      close();
      return;
    }
    haptic.success();
    onAdd(v);
    close();
  };

  if (!editing) {
    return (
      <Chip
        label={label}
        onPress={() => setEditing(true)}
        style={styles.dashed}
        left={<Icon name="add" size={16} color={colors.primary} />}
      />
    );
  }

  return (
    <View style={styles.field}>
      <TextInput
        autoFocus
        value={value}
        onChangeText={setValue}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        selectionColor={colors.primary}
        maxLength={maxLength}
        autoCapitalize="words"
        returnKeyType="done"
        onSubmitEditing={submit}
        onBlur={() => !value.trim() && close()}
        style={styles.input}
      />
      <Pressable onPress={submit} hitSlop={6} accessibilityRole="button" accessibilityLabel="Add" style={styles.add}>
        <Icon name="checkmark" size={16} color={colors.white} />
      </Pressable>
      <Pressable onPress={close} hitSlop={6} accessibilityRole="button" accessibilityLabel="Cancel">
        <Icon name="close" size={16} color={colors.textSecondary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  dashed: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.primary, backgroundColor: 'transparent' },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    minWidth: 220,
    paddingLeft: 16,
    paddingRight: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  input: { flex: 1, color: colors.text, fontFamily: fonts.medium, fontSize: 14, paddingVertical: 0 },
  add: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
});

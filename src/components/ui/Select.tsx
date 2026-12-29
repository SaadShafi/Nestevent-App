import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

import { AppText } from './AppText';
import { BottomSheet } from './BottomSheet';
import { Icon } from './Icon';
import { Input, type InputProps } from './Input';
import { SearchBar } from './SearchBar';

export type SelectOption<T extends string = string> = { value: T; label: string; description?: string };

type Props<T extends string> = Omit<InputProps, 'value' | 'onChange' | 'onChangeText' | 'onPressField'> & {
  options: SelectOption<T>[];
  value?: T | null;
  onChange: (value: T) => void;
  sheetTitle?: string;
  /** Search field above the options, for long lists (Country, State). */
  searchable?: boolean;
  searchPlaceholder?: string;
};

/** Dropdown field that opens a bottom sheet of options (Organization Type, Category, etc.). */
export function Select<T extends string>({
  options,
  value,
  onChange,
  sheetTitle,
  placeholder = 'Select',
  searchable = false,
  searchPlaceholder = 'Search',
  ...rest
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const current = options.find((o) => o.value === value);
  const shown = useMemo(() => {
    const q = searchable ? query.trim().toLowerCase() : '';
    return q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;
  }, [options, query, searchable]);
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  return (
    <>
      <Input
        {...rest}
        placeholder={placeholder}
        value={current?.label ?? ''}
        onPressField={() => setOpen(true)}
        right={<Icon name="chevron-down" size={18} color={colors.textSecondary} />}
      />
      <BottomSheet visible={open} onClose={close} title={sheetTitle ?? rest.label ?? 'Select'} scroll>
        {searchable ? (
          <SearchBar value={query} onChangeText={setQuery} placeholder={searchPlaceholder} containerStyle={styles.search} />
        ) : null}
        {searchable && shown.length === 0 ? (
          <AppText secondary center style={styles.empty}>
            No matches
          </AppText>
        ) : null}
        {shown.map((o) => {
          const active = o.value === value;
          return (
            <Pressable
              key={o.value}
              onPress={() => {
                onChange(o.value);
                close();
              }}
              style={[styles.row, active && styles.active]}>
              <View style={styles.flex}>
                <AppText variant="title">{o.label}</AppText>
                {o.description ? (
                  <AppText variant="caption" secondary>
                    {o.description}
                  </AppText>
                ) : null}
              </View>
              {active ? <Icon name="checkmark-circle" size={20} color={colors.primary} /> : null}
            </Pressable>
          );
        })}
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 16,
    marginBottom: 8,
    backgroundColor: colors.surface,
  },
  active: { borderWidth: 1.5, borderColor: colors.primary },
  flex: { flex: 1 },
  search: { marginBottom: 12 },
  empty: { paddingVertical: 24 },
});

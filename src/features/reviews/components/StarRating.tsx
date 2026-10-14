import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/components/ui';
import { haptic } from '@/lib/haptics';

/** Figma review stars: orange filled, grey empty. */
export const STAR_ON = '#FF8800';
export const STAR_OFF = '#8A8A8A';

type Props = {
  /** 0–5; display mode rounds to the nearest half star. */
  value: number;
  size?: number;
  gap?: number;
  /** Makes each star tappable (whole stars only). */
  onChange?: (value: number) => void;
  style?: StyleProp<ViewStyle>;
};

/** Five stars, read-only by default or tappable when `onChange` is set. */
export function StarRating({ value, size = 16, gap = 4, onChange, style }: Props) {
  const rounded = Math.round(value * 2) / 2;
  return (
    <View style={[styles.row, { gap }, style]} accessibilityLabel={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => {
        const name = rounded >= i ? 'star' : rounded >= i - 0.5 ? 'star-half' : 'star';
        const color = rounded >= i - 0.5 ? STAR_ON : STAR_OFF;
        const star = <Icon name={name} size={size} color={color} />;
        if (!onChange) return <View key={i}>{star}</View>;
        return (
          <Pressable
            key={i}
            hitSlop={gap / 2 + 2}
            onPress={() => {
              haptic.selection();
              onChange(i);
            }}
            accessibilityRole="button"
            accessibilityLabel={`${i} star${i > 1 ? 's' : ''}`}
            accessibilityState={{ selected: value >= i }}>
            {star}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
});

import { Image } from 'expo-image';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText, Icon } from '@/components/ui';
import type { EventItem } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

import { shortTime } from '../../utils';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sat, 29 Aug - 9:00 PM" */
function eventWhen(iso: string) {
  const d = new Date(iso);
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} - ${shortTime(d)}`;
}

type Props = { event: EventItem; onPress?: () => void; style?: StyleProp<ViewStyle> };

/** Event summary (flyer, title, date/time, venue/city) heading the per-event Tracking Link / Promo Code screens. */
export function MarketingEventCard({ event, onPress, style }: Props) {
  return (
    <Pressable
      disabled={!onPress}
      onPress={() => {
        haptic.light();
        onPress?.();
      }}
      style={({ pressed }) => [styles.card, pressed && styles.pressed, style]}>
      <Image source={{ uri: event.cover }} style={styles.cover} contentFit="cover" transition={200} />
      <View style={styles.flex}>
        <AppText variant="h2" numberOfLines={1}>
          {event.title}
        </AppText>
        <AppText variant="body" secondary numberOfLines={1}>
          {eventWhen(event.startDate)}
        </AppText>
        <AppText variant="body" secondary numberOfLines={1}>
          {[event.venueName, event.city].filter(Boolean).join(', ')}
        </AppText>
      </View>
      {onPress ? <Icon name="chevron-forward" size={20} color={colors.text} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 8,
    paddingRight: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
  },
  pressed: { opacity: 0.85 },
  cover: { width: 84, height: 76, borderRadius: radius.sm, backgroundColor: colors.surface },
  flex: { flex: 1, gap: 2 },
});

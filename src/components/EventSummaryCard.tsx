import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText } from '@/components/ui';
import type { EventItem } from '@/data/types';
import { formatTime } from '@/lib/format';
import { colors, radius } from '@/theme';

/** "Sat,29 Aug - 9:00 PM" (Figma event summary format). */
export function shortEventWhen(iso: string) {
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-US', { weekday: 'short' })},${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' })} - ${formatTime(d)}`;
}

/** Thumbnail + title + date + place card at the top of Request Refund / Review Request / Request Status. */
export function EventSummaryCard({ event, style }: { event: EventItem; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.card, style]}>
      <Image source={{ uri: event.cover }} style={styles.thumb} contentFit="cover" transition={150} />
      <View style={styles.flex}>
        <AppText variant="h3" numberOfLines={1} style={styles.title}>
          {event.title}
        </AppText>
        <AppText variant="caption" secondary style={styles.line}>
          {shortEventWhen(event.startDate)}
        </AppText>
        <AppText variant="caption" secondary style={styles.line} numberOfLines={1}>
          {[event.venueName, event.city].filter(Boolean).join(', ')}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 6,
    paddingRight: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  thumb: { width: 80, height: 66, borderRadius: radius.sm },
  title: { fontSize: 18 },
  line: { marginTop: 4, fontSize: 12 },
});

import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Icon } from '@/components/ui';
import type { Organization } from '@/data/types';
import { formatCompact } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { colors } from '@/theme';

/**
 * Organizer logo + name + orange star rating row (Event Details). The row opens the organization page;
 * when `eventId` is given the rating opens that event's reviews.
 */
export function OrganizerRow({ org, eventId }: { org: Organization; eventId?: string }) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => {
        haptic.light();
        router.push(`/organization/${org.id}`);
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`Organized by ${org.name}`}>
      <Image source={{ uri: org.logo }} style={styles.logo} contentFit="cover" />
      <View style={styles.flex}>
        <AppText variant="title" style={styles.name}>
          {org.name}
        </AppText>
        <Pressable
          disabled={!eventId}
          onPress={() => {
            haptic.light();
            router.push(`/event/${eventId}/reviews`);
          }}
          hitSlop={8}
          style={({ pressed }) => [styles.rating, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="See ratings and reviews">
          <Icon name="star" size={13} color={colors.primary} />
          <AppText variant="captionMedium" secondary>
            {org.rating.toFixed(1)}
          </AppText>
          <AppText variant="caption" muted>
            ({formatCompact(org.ratingCount)}+)
          </AppText>
        </Pressable>
      </View>
      <Icon name="chevron-forward" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  pressed: { opacity: 0.8 },
  flex: { flex: 1 },
  logo: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceHigh },
  name: { fontSize: 18, lineHeight: 22 },
  rating: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, marginTop: 2 },
});

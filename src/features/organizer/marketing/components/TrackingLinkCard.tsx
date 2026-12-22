import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Icon, IconButton } from '@/components/ui';
import type { OrgTrackingLink } from '@/api/ext/organizerBusiness';
import type { TrackingLink } from '@/data/types';
import { formatCurrency, timeAgo } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

import { formatNumber } from '../../utils';
import { TRACKING_SOURCES, TrackingSourceLogo } from './TrackingSourceLogo';

type Props = {
  link: TrackingLink;
  onCopy: () => void;
  onMore: () => void;
  /** Tapping the card opens Link Performance (list only). */
  onPress?: () => void;
  /** Shows a pencil next to the name (Link Performance header card). */
  onRename?: () => void;
};

/** Tracking link card: source logo, name + channel, url + Copy Link, ··· menu, Clicks / Sales / Revenue / Conversion. */
export function TrackingLinkCard({ link, onCopy, onMore, onPress, onRename }: Props) {
  return (
    <Pressable
      disabled={!onPress}
      onPress={() => {
        haptic.light();
        onPress?.();
      }}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
      <View style={styles.top}>
        <TrackingSourceLogo source={link.source} size={50} />
        <View style={styles.flex}>
          <View style={styles.nameRow}>
            <AppText variant="h3" numberOfLines={1} style={styles.shrink}>
              {link.name}
            </AppText>
            {onRename ? (
              <Pressable onPress={onRename} hitSlop={10} accessibilityLabel="Rename tracking link">
                <Icon name="pencil" size={15} color={colors.text} />
              </Pressable>
            ) : null}
          </View>
          <AppText variant="caption" secondary>
            {TRACKING_SOURCES[link.source].group}
            {(link as OrgTrackingLink).active === false ? ' · Inactive' : ''}
            {link.lastActivityAt ? ` · Active ${timeAgo(link.lastActivityAt)}` : ''}
          </AppText>
          <View style={styles.urlRow}>
            <AppText variant="caption" secondary numberOfLines={1} style={styles.shrink}>
              {link.url}
            </AppText>
            <Pressable onPress={onCopy} hitSlop={6} style={({ pressed }) => [styles.copy, pressed && styles.pressed]}>
              <AppText variant="captionMedium" style={styles.copyText}>
                Copy Link
              </AppText>
            </Pressable>
          </View>
        </View>
      </View>
      <IconButton
        name="ellipsis-horizontal"
        size={30}
        iconSize={18}
        backgroundColor="transparent"
        onPress={onMore}
        accessibilityLabel="More options"
        style={styles.more}
      />
      <View style={styles.stats}>
        <Stat value={formatNumber(link.clicks)} label="Clicks" />
        <View style={styles.sep} />
        <Stat value={formatNumber(link.sales)} label="Sales" />
        <View style={styles.sep} />
        <Stat value={formatCurrency(link.revenue)} label="Revenue" />
        <View style={styles.sep} />
        <Stat value={`${link.conversion.toFixed(1)}%`} label="Conversion" />
      </View>
    </Pressable>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <AppText variant="title" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </AppText>
      <AppText variant="caption" muted>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 14,
    marginBottom: 12,
    gap: 16,
  },
  pressed: { opacity: 0.85 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingRight: 24 },
  flex: { flex: 1, gap: 1 },
  shrink: { flexShrink: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  urlRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  copy: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  copyText: { fontSize: 10, lineHeight: 14 },
  more: { position: 'absolute', top: 4, right: 4 },
  stats: { flexDirection: 'row', alignItems: 'center' },
  stat: { flex: 1, gap: 2, alignItems: 'center' },
  sep: { width: StyleSheet.hairlineWidth, height: 26, backgroundColor: colors.border },
});

import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { Icon, type IoniconName } from '@/components/ui';
import type { TrackingSource } from '@/data/types';
import { colors } from '@/theme';

type SourceMeta = {
  /** Tile / chip label, e.g. "Instagram". */
  label: string;
  /** Channel group shown under the link name, e.g. "Social Media". */
  group: string;
  icon: IoniconName;
  /** Logo tile background (solid or gradient) + glyph colour. */
  bg: string | readonly [string, string, ...string[]];
  fg: string;
};

const SOCIAL = 'Social Media';

export const TRACKING_SOURCES: Record<TrackingSource, SourceMeta> = {
  instagram: {
    label: 'Instagram',
    group: SOCIAL,
    icon: 'logo-instagram',
    bg: ['#FEDA75', '#FA7E1E', '#D62976', '#962FBF', '#4F5BD5'],
    fg: colors.white,
  },
  tiktok: { label: 'TikTok', group: SOCIAL, icon: 'logo-tiktok', bg: colors.black, fg: colors.white },
  snapchat: { label: 'Snapchat', group: SOCIAL, icon: 'logo-snapchat', bg: '#FFFC00', fg: colors.black },
  facebook: { label: 'Facebook', group: SOCIAL, icon: 'logo-facebook', bg: '#1877F2', fg: colors.white },
  x: { label: 'X', group: SOCIAL, icon: 'logo-x', bg: colors.black, fg: colors.white },
  youtube: { label: 'YouTube', group: SOCIAL, icon: 'logo-youtube', bg: '#FF0000', fg: colors.white },
  email: { label: 'Email', group: 'Email', icon: 'mail', bg: '#2563EB', fg: colors.white },
  sms: { label: 'SMS', group: 'SMS', icon: 'chatbubble-ellipses', bg: colors.success, fg: colors.white },
  website: { label: 'Website / Blog', group: 'Website', icon: 'link', bg: colors.black, fg: colors.white },
  influencer: { label: 'Influencer', group: 'Influencer', icon: 'people', bg: '#7C3AED', fg: colors.white },
  qr: { label: 'QR Code', group: 'QR Code', icon: 'qr-code', bg: colors.surfaceHigh, fg: colors.white },
  other: { label: 'Other', group: 'Other', icon: 'ellipsis-horizontal', bg: colors.surfaceHigh, fg: colors.white },
};

/** The nine channels offered when creating a link (all external — every link opens the event page). */
export const CREATE_SOURCES: TrackingSource[] = [
  'instagram',
  'tiktok',
  'snapchat',
  'facebook',
  'x',
  'email',
  'sms',
  'website',
  'other',
];

/** Rounded-square brand tile for a tracking link's source (Instagram gradient, Snapchat yellow…). */
export function TrackingSourceLogo({ source, size = 56 }: { source: TrackingSource; size?: number }) {
  const meta = TRACKING_SOURCES[source];
  const box = { width: size, height: size, borderRadius: size * 0.26 };
  const glyph = <Icon name={meta.icon} size={size * 0.55} color={meta.fg} />;
  if (typeof meta.bg !== 'string') {
    return (
      <LinearGradient colors={meta.bg} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={[styles.tile, box]}>
        {glyph}
      </LinearGradient>
    );
  }
  return <View style={[styles.tile, box, { backgroundColor: meta.bg }, meta.bg === colors.black && styles.ring]}>{glyph}</View>;
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center' },
  ring: { borderWidth: 1, borderColor: colors.border },
});

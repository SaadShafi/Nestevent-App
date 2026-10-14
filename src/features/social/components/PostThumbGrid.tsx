import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText, Icon } from '@/components/ui';
import type { Post } from '@/data/types';
import { formatCompact } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { colors, layout, radius } from '@/theme';

import { MediaThumb } from './PostVideo';

const GAP = 6;
const COLUMNS = 3;

type Props = {
  posts: Post[];
  /** Horizontal padding of the parent container (used to compute tile width). */
  horizontalPadding?: number;
};

/** 3-column grid of real posts (organization pages): cover media, like count, video / multi-media badge. */
export function PostThumbGrid({ posts, horizontalPadding = layout.screenPadding }: Props) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const tile = Math.floor((width - horizontalPadding * 2 - GAP * (COLUMNS - 1)) / COLUMNS);
  const tileH = Math.round(tile * 1.2);

  return (
    <View style={styles.grid}>
      {posts.map((post) => {
        const kind = post.mediaKinds?.[0];
        const hasVideo = post.mediaKinds?.includes('video');
        return (
          <Pressable
            key={post.id}
            onPress={() => {
              haptic.light();
              router.push(`/post/${post.id}`);
            }}
            accessibilityRole="imagebutton"
            accessibilityLabel={post.caption || 'Open post'}
            style={({ pressed }) => [styles.tile, { width: tile, height: tileH }, pressed && styles.pressed]}>
            <MediaThumb uri={post.media[0]} kind={kind} badgeSize={0} />
            <LinearGradient colors={['transparent', 'rgba(0,0,0,0.65)']} style={styles.shade} pointerEvents="none" />
            {hasVideo || post.media.length > 1 ? (
              <View style={styles.badge} pointerEvents="none">
                <Icon name={hasVideo ? 'videocam' : 'copy'} size={14} color={colors.white} />
              </View>
            ) : null}
            <View style={styles.caption} pointerEvents="none">
              <Icon name="heart-outline" size={12} color={colors.white} />
              <AppText variant="captionMedium">{formatCompact(post.likes)}</AppText>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { borderRadius: radius.sm + 2, overflow: 'hidden', backgroundColor: colors.surface },
  pressed: { opacity: 0.85 },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 70 },
  badge: { position: 'absolute', top: 6, right: 6 },
  caption: { position: 'absolute', left: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
});

import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { AppText, Icon } from '@/components/ui';
import { IMG } from '@/data/images';
import type { Post } from '@/data/types';
import { formatCompact } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useSocialStore } from '@/store';
import { colors, layout, radius } from '@/theme';

const GAP = 6;
const COLUMNS = 3;

type Props = {
  /** Images to render; defaults to the placeholder grid. */
  images?: readonly string[];
  /** Horizontal padding of the parent container (used to compute tile width). */
  horizontalPadding?: number;
  /** Specific posts to show (cover = first media); each tile opens its own post. Overrides `images`. */
  posts?: readonly Post[];
};

/** 3-column grid of post tiles with a "♥ 12k" likes caption; tapping opens the post. */
export function PostGrid({ images = IMG.grid, horizontalPadding = layout.screenPadding, posts: ownPosts }: Props) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const allPosts = useSocialStore((s) => s.posts);
  const posts = ownPosts ?? allPosts;
  const tiles = ownPosts ? ownPosts.map((p) => p.media[0] ?? IMG.grid[0]) : images;

  const tile = Math.floor((width - horizontalPadding * 2 - GAP * (COLUMNS - 1)) / COLUMNS);
  const tileH = Math.round(tile * 1.2);

  const open = (index: number) => {
    haptic.light();
    const post = posts.length ? posts[index % posts.length] : undefined;
    if (post) router.push(`/post/${post.id}` as never);
  };

  return (
    <View style={styles.grid}>
      {tiles.map((uri, i) => {
        const post = posts.length ? posts[i % posts.length] : undefined;
        // The real like count of the tile's post (placeholder tiles without a post show none).
        const likes = post?.likes;
        return (
          <Pressable
            key={`${uri}-${i}`}
            onPress={() => open(i)}
            accessibilityRole="imagebutton"
            style={({ pressed }) => [styles.tile, { width: tile, height: tileH }, pressed && styles.pressed]}>
            <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} cachePolicy="memory-disk" />
            <LinearGradient colors={['transparent', 'rgba(0,0,0,0.65)']} style={styles.shade} />
            {post?.mediaKinds?.includes('video') ? (
              <View style={styles.videoBadge} pointerEvents="none">
                <Icon name="videocam" size={14} color={colors.white} />
              </View>
            ) : null}
            {likes != null ? (
              <View style={styles.caption} accessibilityLabel={`${likes} ${likes === 1 ? 'like' : 'likes'}`}>
                <Icon name="heart" size={12} color={colors.white} />
                <AppText variant="captionMedium">{formatCompact(likes)}</AppText>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, marginTop: 20 },
  tile: { borderRadius: radius.sm + 2, overflow: 'hidden', backgroundColor: colors.surface },
  pressed: { opacity: 0.85 },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 70 },
  videoBadge: { position: 'absolute', top: 6, right: 6 },
  caption: { position: 'absolute', left: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 4 },
});

import { useEvent } from 'expo';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/components/ui';
import type { MediaKind } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { colors } from '@/theme';

/**
 * expo-video is a native module: a dev client built before it was added throws "Cannot find native module
 * 'ExpoVideo'" at import time, which took down every screen that shows posts. Load it guarded and fall back to a
 * static poster with a play badge until the app is rebuilt.
 */
let ExpoVideo: typeof import('expo-video') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ExpoVideo = require('expo-video') as typeof import('expo-video');
} catch {
  ExpoVideo = null;
}

type Props = {
  uri: string;
  /** Autoplays (muted, looping) while true; pauses otherwise. */
  active: boolean;
  /** Show the mute toggle (feed / view post). */
  controls?: boolean;
  /** Offset of the mute toggle from the top (clears overlaid headers). */
  controlsTop?: number;
  style?: StyleProp<ViewStyle>;
};

/** Post video (expo-video): muted looping autoplay while visible, tap the speaker badge to unmute. */
export function PostVideo(props: Props) {
  if (!ExpoVideo) {
    return (
      <View style={[styles.fill, props.style]} pointerEvents="none">
        <PlayBadge />
      </View>
    );
  }
  return <NativePostVideo {...props} video={ExpoVideo} />;
}

function NativePostVideo({ uri, active, controls, controlsTop = 0, style, video }: Props & { video: typeof import('expo-video') }) {
  const { useVideoPlayer, VideoView } = video;
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
  });
  const [muted, setMuted] = useState(true);
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });

  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [active, player]);

  const toggleMute = () => {
    haptic.selection();
    player.muted = !muted;
    setMuted(!muted);
  };

  return (
    <View style={[styles.fill, style]} pointerEvents="box-none">
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} pointerEvents="none" />
      {!isPlaying ? <PlayBadge /> : null}
      {controls ? (
        <Pressable
          onPress={toggleMute}
          hitSlop={10}
          style={[styles.mute, { top: controlsTop + 12 }]}
          accessibilityRole="button"
          accessibilityLabel={muted ? 'Unmute video' : 'Mute video'}>
          <Icon name={muted ? 'volume-mute' : 'volume-high'} size={16} color={colors.white} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Centered translucent play glyph over a paused video / video thumbnail. */
export function PlayBadge({ size = 56 }: { size?: number }) {
  return (
    <View pointerEvents="none" style={styles.badgeWrap}>
      <View style={[styles.badge, { width: size, height: size, borderRadius: size / 2 }]}>
        <Icon name="play" size={size * 0.45} color={colors.white} />
      </View>
    </View>
  );
}

/** Static thumbnail of a media item: an image, or the first frame of a (paused) video with a play badge (badgeSize 0 hides it). */
export function MediaThumb({ uri, kind, badgeSize = 36 }: { uri: string; kind?: MediaKind; badgeSize?: number }) {
  if (kind === 'video') return <VideoThumb uri={uri} badgeSize={badgeSize} />;
  return <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />;
}

function VideoThumb({ uri, badgeSize }: { uri: string; badgeSize: number }) {
  if (!ExpoVideo) {
    return (
      <View style={[StyleSheet.absoluteFill, styles.thumb]} pointerEvents="none">
        {badgeSize > 0 ? <PlayBadge size={badgeSize} /> : null}
      </View>
    );
  }
  return <NativeVideoThumb uri={uri} badgeSize={badgeSize} video={ExpoVideo} />;
}

function NativeVideoThumb({ uri, badgeSize, video }: { uri: string; badgeSize: number; video: typeof import('expo-video') }) {
  const { useVideoPlayer, VideoView } = video;
  const player = useVideoPlayer(uri, (p) => {
    p.muted = true;
  });
  return (
    <View style={[StyleSheet.absoluteFill, styles.thumb]} pointerEvents="none">
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} />
      {badgeSize > 0 ? <PlayBadge size={badgeSize} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.black },
  thumb: { backgroundColor: colors.surface },
  badgeWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  badge: { backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', paddingLeft: 3 },
  mute: {
    position: 'absolute',
    right: 16,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});

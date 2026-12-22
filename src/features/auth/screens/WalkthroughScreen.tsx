import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, Icon } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { useAuthStore } from '@/store';
import { colors, radius } from '@/theme';

import { useServerContent } from '../../settings/useServerContent';
import { WalkthroughPage, type WalkthroughSlide } from '../components/WalkthroughPage';

/**
 * Walkthrough artwork, one entry per slide in order. To swap in the client's new artwork, drop the files into
 * assets/images and change only this array (slide 4 reuses slide 1's photo until organizer artwork arrives).
 */
const WALKTHROUGH_IMAGES = [
  require('@/assets/images/walkthrough-1.jpg'),
  require('@/assets/images/walkthrough-2.jpg'),
  require('@/assets/images/walkthrough-3.jpg'),
  require('@/assets/images/walkthrough-1.jpg'),
] as const;

const COPY: Omit<WalkthroughSlide, 'image'>[] = [
  {
    key: 'discover',
    title: 'Discover Events\nNear You',
    body: 'Find parties, concerts and nights out around you, picked for your interests and your city.',
  },
  {
    key: 'tickets',
    title: 'Tickets & Guest\nList in a Tap',
    body: 'Buy tickets or get on the guest list in seconds. Your passes live in the app, ready at the door.',
  },
  {
    key: 'social',
    title: 'Connect With\nYour People',
    body: 'Follow friends and organizers, see who is going, and share the night on the Nest feed.',
  },
  {
    key: 'organizers',
    title: 'Host Events\non Nest',
    body: 'Organizers create events, sell tickets and track sales and check-ins from one dashboard.',
  },
];

const GUEST_SLIDES: WalkthroughSlide[] = COPY.map((c, i) => ({ ...c, image: WALKTHROUGH_IMAGES[i] ?? WALKTHROUGH_IMAGES[0] }));
/** Organizers see the hosting slide first. */
const ORGANIZER_SLIDES: WalkthroughSlide[] = [GUEST_SLIDES[3], ...GUEST_SLIDES.slice(0, 3)];

export function WalkthroughScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const listRef = useRef<FlatList<WalkthroughSlide>>(null);
  const [index, setIndex] = useState(0);
  const setWalkthroughSeen = useAuthStore((s) => s.setWalkthroughSeen);
  const bundled = useAuthStore((s) => s.role) === 'organizer' ? ORGANIZER_SLIDES : GUEST_SLIDES;
  // API mode: slides published in the CMS (GET /content/walkthrough). The bundled slides are the fallback when
  // the request fails or nothing is published; a slide without an image uses the bundled artwork at its position.
  const content = useServerContent('walkthrough');
  const serverSlides = useMemo<WalkthroughSlide[]>(
    () =>
      (content.content?.items ?? [])
        .filter((it) => it.title || it.body)
        .map((it, i) => ({
          key: `cms-${i}`,
          title: it.title ?? '',
          body: it.body ?? '',
          image: it.image ? { uri: it.image } : WALKTHROUGH_IMAGES[i % WALKTHROUGH_IMAGES.length],
        })),
    [content.content],
  );
  const SLIDES = serverSlides.length ? serverSlides : bundled;

  const finish = () => {
    haptic.medium();
    setWalkthroughSeen();
    router.replace('/(auth)/login');
  };

  const next = () => {
    if (index >= SLIDES.length - 1) return finish();
    haptic.light();
    listRef.current?.scrollToIndex({ index: index + 1, animated: true });
  };

  const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / width);
    if (i !== index) setIndex(Math.min(Math.max(i, 0), SLIDES.length - 1));
  };

  if (content.status === 'loading') {
    return (
      <View style={[styles.root, styles.center]}>
        <StatusBar style="light" />
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <FlatList
        ref={listRef}
        data={SLIDES}
        keyExtractor={(s) => s.key}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onMomentumEnd}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item }) => (
          <WalkthroughPage slide={item} width={width} height={height} bottomInset={insets.bottom} />
        )}
      />

      <Pressable
        onPress={finish}
        hitSlop={8}
        accessibilityRole="button"
        style={({ pressed }) => [styles.skip, { top: insets.top + 8 }, pressed && styles.pressed]}>
        <AppText variant="label">Skip</AppText>
      </Pressable>

      <View style={[styles.footer, { bottom: Math.max(insets.bottom, 16) + 8 }]}>
        <View style={styles.dashes}>
          {SLIDES.map((s, i) => (
            <View key={s.key} style={[styles.dash, i === index && styles.dashActive]} />
          ))}
        </View>
        <Pressable
          onPress={next}
          accessibilityRole="button"
          accessibilityLabel={index === SLIDES.length - 1 ? 'Finish' : 'Next'}
          style={({ pressed }) => [styles.next, pressed && styles.pressed]}>
          <Icon name="arrow-forward" size={22} color={colors.white} style={styles.nextIcon} />
        </Pressable>
      </View>
    </View>
  );
}

export default WalkthroughScreen;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  skip: {
    position: 'absolute',
    right: 16,
    backgroundColor: colors.surface,
    paddingHorizontal: 22,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.8 },
  footer: {
    position: 'absolute',
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  dashes: { flexDirection: 'row', gap: 6, paddingBottom: 6 },
  dash: { width: 22, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)' },
  dashActive: { width: 44, backgroundColor: colors.primary },
  next: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nextIcon: { transform: [{ rotate: '-45deg' }] },
});

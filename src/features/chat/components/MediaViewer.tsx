import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Modal, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, IconButton } from '@/components/ui';
import type { Attachment } from '@/data/types';
import { PostVideo } from '@/features/social/components/PostVideo';
import { haptic } from '@/lib/haptics';
import { colors } from '@/theme';

type Props = {
  items: Attachment[];
  /** Page to open on; `null` hides the viewer. */
  index: number | null;
  onClose: () => void;
};

/** Full-screen photo / video viewer. Swipe left / right between the items of a group ("2 / 5"). */
export function MediaViewer({ items, index, onClose }: Props) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<Attachment>>(null);
  const [page, setPage] = useState(index ?? 0);

  useEffect(() => {
    if (index != null) setPage(index);
  }, [index]);

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / width);
    if (next !== page) {
      haptic.selection();
      setPage(next);
    }
  };

  return (
    <Modal visible={index != null} transparent={false} animationType="fade" onRequestClose={onClose} supportedOrientations={['portrait']}>
      <StatusBar style="light" />
      <View style={styles.root}>
        {index != null ? (
          <FlatList
            ref={listRef}
            data={items}
            horizontal
            pagingEnabled
            // Start on the tapped item. (initialScrollIndex landed on the wrong page inside the Modal.)
            contentOffset={{ x: index * width, y: 0 }}
            onLayout={() => listRef.current?.scrollToOffset({ offset: index * width, animated: false })}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            initialNumToRender={items.length}
            keyExtractor={(a, i) => `${a.uri}-${i}`}
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onScrollEnd}
            renderItem={({ item, index: i }) => (
              <View style={{ width, height }}>
                {item.kind === 'video' ? (
                  <PostVideo uri={item.uri} active={i === page} controls controlsTop={insets.top + 60} style={StyleSheet.absoluteFill} />
                ) : (
                  <Image source={{ uri: item.uri }} style={StyleSheet.absoluteFill} contentFit="contain" transition={120} />
                )}
              </View>
            )}
          />
        ) : null}

        <View style={[styles.top, { top: insets.top + 8 }]}>
          <IconButton name="close" onPress={onClose} backgroundColor="rgba(255,255,255,0.15)" accessibilityLabel="Close preview" />
          {items.length > 1 ? (
            <View style={styles.counter}>
              <AppText variant="label">
                {page + 1} / {items.length}
              </AppText>
            </View>
          ) : null}
          <View style={styles.spacer} />
        </View>

        {items.length > 1 ? (
          <View style={[styles.dots, { bottom: insets.bottom + 20 }]} pointerEvents="none">
            {items.map((_, i) => (
              <View key={i} style={[styles.dot, i === page && styles.dotOn]} />
            ))}
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.black },
  top: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  counter: { backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  spacer: { width: 44 },
  dots: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.35)' },
  dotOn: { backgroundColor: colors.white, width: 16 },
});

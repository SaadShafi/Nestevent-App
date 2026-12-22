import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { formatBytes } from '@/components/AttachmentPicker';
import { AppText, Avatar, Icon } from '@/components/ui';
import { API_ENABLED } from '@/api/config';
import { findUser } from '@/data/mock';
import type { Attachment } from '@/data/types';
import { messageAttachments, type ChatMessage } from '@/store';
import { colors, radius } from '@/theme';

import { MediaViewer } from './MediaViewer';

import { NEUTRAL_USER_NAME, shortClock } from '../utils';

type Props = {
  message: ChatMessage;
  /** The other person (API mode embeds them in the conversation); mock mode looks the sender up. */
  sender?: { name: string; avatar: string };
  /** Failed send: tap to retry. */
  onRetry?: () => void;
  /** Own message: long-press to delete. */
  onLongPress?: () => void;
};

/** Incoming (dark, avatar below-left) or outgoing (orange, double-check) chat bubble with image / file attachments. */
export function MessageBubble({ message, sender: senderProp, onRetry, onLongPress }: Props) {
  const mine = message.senderId === 'me';
  const hasText = message.text.trim().length > 0;
  const attachments = messageAttachments(message);
  const hasMedia = attachments.some((a) => a.kind !== 'file');
  if (mine) {
    // API mode: clock while sending, alert when failed, single / double check = delivered / read.
    const receipt =
      message.status === 'sending' ? 'time-outline' : message.status === 'failed' ? 'alert-circle' : !API_ENABLED || message.read ? 'checkmark-done' : 'checkmark';
    return (
      <Pressable
        style={styles.outWrap}
        onPress={onRetry}
        onLongPress={onLongPress}
        disabled={!onRetry && !onLongPress}
        accessibilityHint={onRetry ? 'Not sent. Tap to retry.' : onLongPress ? 'Long press to delete' : undefined}>
        <View style={[styles.outBubble, hasMedia ? styles.mediaBubble : null, message.status === 'failed' && styles.failed]}>
          {attachments.length ? <Attachments items={attachments} mine /> : null}
          {hasText ? (
            <AppText variant="bodyMedium" style={styles.outText}>
              {message.text}
            </AppText>
          ) : null}
          <View style={styles.meta}>
            <AppText variant="caption" style={styles.outMeta}>
              {shortClock(message.at)}
            </AppText>
            <Icon name={receipt} size={13} color={colors.white} />
          </View>
        </View>
        <View style={styles.outTail} />
        {message.status === 'failed' ? (
          <AppText variant="caption" color={colors.danger} style={styles.failedText}>
            Not sent · Tap to retry
          </AppText>
        ) : null}
      </Pressable>
    );
  }
  const sender = senderProp
    ? { displayName: senderProp.name, avatar: senderProp.avatar }
    : API_ENABLED
      ? { displayName: NEUTRAL_USER_NAME, avatar: '' }
      : findUser(message.senderId);
  return (
    <View style={styles.inWrap}>
      <View style={styles.inBubble}>
        <AppText variant="caption" secondary style={styles.sender}>
          {sender.displayName}
        </AppText>
        {attachments.length ? <Attachments items={attachments} /> : null}
        <View style={styles.inRow}>
          {hasText ? (
            <AppText variant="body" style={styles.inText}>
              {message.text}
            </AppText>
          ) : (
            <View style={styles.inText} />
          )}
          <AppText variant="caption" muted style={styles.inMeta}>
            {shortClock(message.at)}
          </AppText>
        </View>
        <View style={styles.inTail} />
      </View>
      <Avatar uri={sender.avatar} size={32} style={styles.avatar} />
    </View>
  );
}

/** Photos / videos as one tile or a WhatsApp-style 2×2 album ("+N" on the 4th tile), then any files. Tap to preview. */
function Attachments({ items, mine }: { items: Attachment[]; mine?: boolean }) {
  const { width } = useWindowDimensions();
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const media = items.filter((a) => a.kind !== 'file');
  const files = items.filter((a) => a.kind === 'file');
  const w = Math.min(240, width * 0.6);

  return (
    <>
      {media.length === 1 ? (
        <MediaTile item={media[0]!} width={w} height={Math.min(320, w / ratioOf(media[0]!))} onPress={() => setViewerIndex(0)} />
      ) : media.length > 1 ? (
        <View style={[styles.grid, { width: w }]}>
          {media.slice(0, 4).map((a, i) => {
            const tile = (w - GRID_GAP) / 2;
            const extra = i === 3 && media.length > 4 ? media.length - 4 : 0;
            return (
              <MediaTile key={`${a.uri}-${i}`} item={a} width={tile} height={tile} extra={extra} onPress={() => setViewerIndex(i)} />
            );
          })}
        </View>
      ) : null}
      {files.map((f, i) => (
        <FileRow key={`${f.uri}-${i}`} file={f} mine={mine} />
      ))}
      <MediaViewer items={media} index={viewerIndex} onClose={() => setViewerIndex(null)} />
    </>
  );
}

const GRID_GAP = 4;
const ratioOf = (a: Attachment) => (a.width && a.height ? a.width / a.height : 4 / 3);

function MediaTile({ item, width, height, extra = 0, onPress }: { item: Attachment; width: number; height: number; extra?: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="imagebutton" accessibilityLabel={extra ? `Open ${extra} more` : item.kind === 'video' ? 'Play video' : 'Open photo'}>
      <Image source={{ uri: item.uri }} style={[styles.image, { width, height }]} contentFit="cover" transition={150} />
      {item.kind === 'video' && !extra ? (
        <View style={styles.play}>
          <Icon name="play" size={22} color={colors.white} />
        </View>
      ) : null}
      {extra ? (
        <View style={styles.more}>
          <AppText variant="h1" color={colors.white}>
            +{extra}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}

function FileRow({ file, mine }: { file: Attachment; mine?: boolean }) {
  const openFile = async () => {
    try {
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: file.mimeType, dialogTitle: file.name });
      else await Linking.openURL(file.uri);
    } catch {
      // ignore
    }
  };
  return (
    <Pressable onPress={openFile} style={[styles.file, mine && styles.fileMine]} accessibilityRole="button" accessibilityLabel={`Open ${file.name}`}>
      <View style={[styles.fileIcon, mine && styles.fileIconMine]}>
        <Icon name="document-text" size={20} color={colors.white} />
      </View>
      <View style={styles.fileText}>
        <AppText variant="label" numberOfLines={1} color={colors.white}>
          {file.name ?? 'File'}
        </AppText>
        <AppText variant="caption" color={mine ? 'rgba(255,255,255,0.85)' : colors.textSecondary} numberOfLines={1}>
          {[file.mimeType?.split('/').pop()?.toUpperCase(), formatBytes(file.size)].filter(Boolean).join(' · ')}
        </AppText>
      </View>
      <Icon name="download-outline" size={18} color={colors.white} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  outWrap: { alignSelf: 'flex-end', maxWidth: '80%', marginBottom: 10, marginRight: 8 },
  outBubble: {
    backgroundColor: colors.primary,
    borderRadius: 16,
    borderBottomRightRadius: 4,
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 6,
  },
  mediaBubble: { paddingHorizontal: 6, paddingTop: 6 },
  outText: { color: colors.white, marginTop: 4 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 3, marginTop: 2 },
  outMeta: { color: 'rgba(255,255,255,0.85)', fontSize: 10 },
  failed: { opacity: 0.6 },
  failedText: { alignSelf: 'flex-end', marginTop: 4 },
  outTail: {
    position: 'absolute',
    right: -6,
    bottom: 0,
    width: 0,
    height: 0,
    borderLeftWidth: 8,
    borderLeftColor: colors.primary,
    borderTopWidth: 8,
    borderTopColor: 'transparent',
  },
  inWrap: { alignSelf: 'flex-start', maxWidth: '80%', marginBottom: 10, marginLeft: 4 },
  inBubble: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: 16,
    borderBottomLeftRadius: 4,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 6,
    marginLeft: 8,
  },
  sender: { marginBottom: 2 },
  inRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  inText: { flexShrink: 1, marginTop: 4 },
  inMeta: { fontSize: 10 },
  inTail: {
    position: 'absolute',
    left: -6,
    bottom: 0,
    width: 0,
    height: 0,
    borderRightWidth: 8,
    borderRightColor: colors.surfaceAlt,
    borderTopWidth: 8,
    borderTopColor: 'transparent',
  },
  avatar: { marginTop: 6 },
  image: { borderRadius: radius.md, backgroundColor: colors.surfaceHigh },
  play: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -22,
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP },
  more: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius.md, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  file: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.md, padding: 8, minWidth: 200, marginBottom: 4 },
  fileMine: { backgroundColor: 'rgba(0,0,0,0.18)' },
  fileIcon: { width: 38, height: 38, borderRadius: 10, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  fileIconMine: { backgroundColor: 'rgba(255,255,255,0.22)' },
  fileText: { flex: 1 },
});

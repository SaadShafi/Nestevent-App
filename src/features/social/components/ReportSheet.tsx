import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage, loadTaxonomy } from '@/api';
import { DEFAULT_REPORT_REASONS } from '@/api/ext/social';
import type { ReportTarget } from '@/api/types';
import { AppText, BottomSheet, Button, Chip, Input, useToast } from '@/components/ui';
import type { Post } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { useSocialStore, type ReportReason } from '@/store';
import { colors, radius } from '@/theme';

import { splitCaption } from '../utils';

const REASONS: ReportReason[] = ['Nudity', 'Offensive Language', 'Someone Else', 'Other'];

/** Something other than a post to report (comment, user profile, event). */
export type ReportSubject = { type: ReportTarget; id: string; title: string; subtitle?: string; image?: string };

type Props = { post?: Post | null; target?: ReportSubject | null; visible: boolean; onClose: () => void };

const PILL: Record<ReportTarget, string> = { post: 'Post', comment: 'Comment', user: 'Profile', event: 'Event' };

/** API: reasons from GET /taxonomy/report_reason (keys sent, labels shown); mock: the four fixed reasons. */
function useReasons() {
  const [list, setList] = useState(API_ENABLED ? DEFAULT_REPORT_REASONS : REASONS.map((r) => ({ key: r, label: r })));
  useEffect(() => {
    if (!API_ENABLED) return;
    loadTaxonomy('report_reason').then(
      (l) => l.length && setList(l.map((x) => ({ key: x.key, label: x.label }))),
      () => undefined,
    );
  }, []);
  return list;
}

/** "Report" bottom sheet: post preview, reason chips, optional comment and Submit. */
export function ReportSheet({ post, target, visible, onClose }: Props) {
  const toast = useToast();
  const report = useSocialStore((s) => s.report);
  const reasons = useReasons();
  const [reason, setReason] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visible) {
      setReason(null);
      setComment('');
      setError(null);
    }
  }, [visible]);

  const isOther = reason === 'Other' || reason === 'other';
  const caption = post ? splitCaption(post.caption) : null;
  const subject: ReportSubject | null = post
    ? { type: 'post', id: post.id, title: caption!.title, subtitle: caption!.body || caption!.title, image: post.media[0] }
    : (target ?? null);

  const submit = async () => {
    if (!subject || busy) return;
    if (!reason) {
      setError('Select a reason for your report');
      haptic.error();
      return;
    }
    if (isOther && !comment.trim()) {
      setError('Tell us a bit more about the problem');
      haptic.error();
      return;
    }
    setBusy(true);
    try {
      await report(subject.id, reason, comment.trim(), subject.type);
      haptic.success();
      onClose();
      toast('Report submitted', 'success');
    } catch (e) {
      haptic.error();
      setError(errorMessage(e, 'Could not submit your report'));
    } finally {
      setBusy(false);
    }
  };

  const title = subject?.title ?? '';
  const body = subject?.subtitle ?? '';

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Report" scroll>
      {subject ? (
        <View style={styles.postRow}>
          {subject.image ? <Image source={{ uri: subject.image }} style={styles.thumb} contentFit="cover" /> : null}
          <View style={styles.postBody}>
            <View style={styles.pill}>
              <AppText variant="captionMedium">{PILL[subject.type]}</AppText>
            </View>
            <AppText variant="h3" numberOfLines={1}>
              {title || PILL[subject.type]}
            </AppText>
            <AppText variant="caption" secondary numberOfLines={2}>
              {body || title}
            </AppText>
          </View>
        </View>
      ) : null}

      <AppText variant="label" style={styles.reasonLabel}>
        Reason
      </AppText>
      <View style={styles.chips}>
        {reasons.map((r) => (
          <Chip
            key={r.key}
            label={r.label}
            selected={reason === r.key}
            danger={r.key === 'Other' || r.key === 'other'}
            onPress={() => {
              haptic.selection();
              setReason(r.key);
              setError(null);
            }}
          />
        ))}
      </View>

      <Input
        multiline
        maxLength={100}
        showCounter
        placeholder="Enter Additional Comment"
        value={comment}
        onChangeText={(t) => {
          setComment(t);
          if (error) setError(null);
        }}
        error={error ?? undefined}
        fieldStyle={styles.field}
      />

      <Button title="Submit Report" variant="white" disabled={!reason} loading={busy} onPress={submit} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  postRow: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  thumb: { width: 84, height: 84, borderRadius: radius.sm, backgroundColor: colors.surfaceHigh },
  postBody: { flex: 1, gap: 4 },
  pill: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  reasonLabel: { marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
  field: { minHeight: 150 },
});

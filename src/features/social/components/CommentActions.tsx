import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { errorMessage } from '@/api';
import { BottomSheet, ConfirmDialog, Icon, ListRow, useToast } from '@/components/ui';
import type { Comment } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { useSocialStore } from '@/store';
import { colors } from '@/theme';

import { getUser } from '../api';
import { ReportSheet, type ReportSubject } from './ReportSheet';

/** iOS can't present a modal while another is still dismissing: open the next one after the close animation. */
const AFTER_CLOSE_MS = 300;

/**
 * R4: "…" / long-press menu of a comment. Delete when it's mine (or on my post — the server lets the post owner
 * delete any comment); Report when it's someone else's. Rendered inside the comment list so it stacks above the
 * comments sheet.
 */
export function useCommentActions() {
  const [target, setTarget] = useState<Comment | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [report, setReport] = useState<ReportSubject | null>(null);
  const toast = useToast();
  const deleteComment = useSocialStore((s) => s.deleteComment);
  const postAuthor = useSocialStore((s) => (target ? s.posts.find((p) => p.id === target.postId)?.authorId : undefined));

  const mine = target?.authorId === 'me';
  const canDelete = mine || postAuthor === 'me';
  const canReport = !!target && !mine;

  // Stable: comment rows are memoized on it.
  const open = useCallback((c: Comment) => {
    haptic.selection();
    setTarget(c);
    setMenuOpen(true);
  }, []);

  const startDelete = () => {
    setMenuOpen(false);
    setTimeout(() => setConfirmOpen(true), AFTER_CLOSE_MS);
  };
  const startReport = () => {
    if (!target) return;
    setMenuOpen(false);
    const subject: ReportSubject = { type: 'comment', id: target.id, title: getUser(target.authorId).displayName || 'Comment', subtitle: target.text };
    setTimeout(() => setReport(subject), AFTER_CLOSE_MS);
  };

  const onDelete = () => {
    if (!target) return;
    deleteComment(target.id).then(
      () => {
        haptic.success();
        toast('Comment deleted', 'success');
      },
      (e) => {
        haptic.error();
        toast(errorMessage(e, 'Could not delete this comment'), 'error');
      },
    );
  };

  const element = (
    <>
      <BottomSheet visible={menuOpen} onClose={() => setMenuOpen(false)} title="Comment">
        {canDelete ? <ListRow title="Delete Comment" icon="trash-outline" iconBg="transparent" danger onPress={startDelete} /> : null}
        {canReport ? <ListRow title="Report Comment" icon="flag-outline" iconBg="transparent" onPress={startReport} /> : null}
        <View style={styles.spacer} />
      </BottomSheet>
      <ConfirmDialog
        visible={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        icon={<Icon name="trash" size={48} color={colors.danger} />}
        title="Delete comment?"
        message={mine ? 'Your comment and its replies will be removed.' : 'This comment and its replies will be removed from your post.'}
        cancelLabel="Cancel"
        confirmLabel="Delete"
        onConfirm={onDelete}
      />
      <ReportSheet target={report} visible={!!report} onClose={() => setReport(null)} />
    </>
  );

  return { open, element };
}

const styles = StyleSheet.create({
  spacer: { height: 8 },
});

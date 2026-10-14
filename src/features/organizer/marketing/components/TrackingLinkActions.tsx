import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import { BottomSheet, Button, ConfirmDialog, Icon, Input, ListRow, useToast } from '@/components/ui';
import type { TrackingLink } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { shareContent } from '@/lib/share';
import { useOrganizerStore } from '@/store';
import { colors } from '@/theme';

/** Explanation shown wherever deleting is blocked. */
export const DELETE_RULE = 'You can only delete this link if it has not generated any sales.';

const SHEET_GAP = 280; // let one modal finish closing before the next opens

/** Copy a tracking link's full URL with haptic + toast. */
export function useCopyTrackingLink() {
  const toast = useToast();
  return async (l: TrackingLink) => {
    await Clipboard.setStringAsync(`https://${l.url}`);
    haptic.success();
    toast('Link copied', 'success');
  };
}

export function shareTrackingLink(l: TrackingLink) {
  shareContent({ title: l.name, message: `Get tickets: https://${l.url}`, url: `https://${l.url}` });
}

type Mode = 'menu' | 'rename' | 'delete';

type Props = {
  link: TrackingLink | null;
  /** Which UI to open for `link` — the ··· menu, or straight to rename. */
  initial?: Mode;
  onClose: () => void;
  onDeleted?: () => void;
};

/**
 * ··· menu for a tracking link (Share, Copy, Edit name, Delete) plus the rename sheet and delete confirm.
 * Delete is only possible while the link has no sales; otherwise the row is disabled and explains why.
 */
export function TrackingLinkActions({ link, initial = 'menu', onClose, onDeleted }: Props) {
  const toast = useToast();
  const copy = useCopyTrackingLink();
  const updateTrackingLink = useOrganizerStore((s) => s.updateTrackingLink);
  const removeTrackingLink = useOrganizerStore((s) => s.removeTrackingLink);

  const [mode, setMode] = useState<Mode | null>(null);
  const [current, setCurrent] = useState<TrackingLink | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!link) return;
    setCurrent(link);
    setName(link.name);
    setError(undefined);
    setMode(initial);
  }, [link, initial]);

  const close = () => {
    setMode(null);
    onClose();
  };
  /** Close the menu, then open another sheet / run an action once it's gone. */
  const then = (fn: () => void) => {
    setMode(null);
    setTimeout(fn, SHEET_GAP);
  };

  const canDelete = !!current && current.sales === 0;

  const saveName = () => {
    if (!current) return;
    const clean = name.trim();
    if (!clean) {
      setError('Enter a link name');
      haptic.error();
      return;
    }
    updateTrackingLink(current.id, { name: clean });
    haptic.success();
    toast('Link name updated', 'success');
    close();
  };

  const confirmDelete = () => {
    if (!current) return;
    // ConfirmDialog has already called close().
    if (!removeTrackingLink(current.id)) {
      haptic.error();
      toast(DELETE_RULE, 'error');
      return;
    }
    haptic.success();
    toast('Tracking link deleted', 'success');
    onDeleted?.();
  };

  return (
    <>
      <BottomSheet visible={mode === 'menu'} onClose={close} title={current?.name}>
        <ListRow
          title="Share"
          icon="share-social-outline"
          onPress={() => {
            const l = current;
            close();
            if (l) shareTrackingLink(l);
          }}
        />
        <ListRow
          title="Copy link"
          icon="copy-outline"
          onPress={() => {
            const l = current;
            close();
            if (l) copy(l);
          }}
        />
        <ListRow title="Edit name" icon="pencil-outline" onPress={() => then(() => setMode('rename'))} />
        <ListRow
          title="Delete"
          subtitle={canDelete ? undefined : DELETE_RULE}
          icon="trash-outline"
          danger={canDelete}
          style={!canDelete && styles.disabled}
          onPress={() => {
            if (!canDelete) {
              haptic.error();
              toast(DELETE_RULE, 'error');
              return;
            }
            then(() => setMode('delete'));
          }}
        />
      </BottomSheet>

      <BottomSheet visible={mode === 'rename'} onClose={close} title="Edit link name">
        <Input
          outlined
          label="Link Name"
          placeholder="E.g Instagram Story, TikTok Promo"
          value={name}
          onChangeText={(t) => {
            setName(t);
            setError(undefined);
          }}
          maxLength={40}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={saveName}
          error={error}
        />
        <Button title="Save" variant="white" onPress={saveName} />
      </BottomSheet>

      <ConfirmDialog
        visible={mode === 'delete'}
        onClose={close}
        icon={<Icon name="trash-outline" size={28} color={colors.danger} />}
        title="Delete tracking link?"
        message={current ? `"${current.name}" will stop tracking clicks. This can't be undone.` : undefined}
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={confirmDelete}
      />
    </>
  );
}

const styles = StyleSheet.create({
  disabled: { opacity: 0.5 },
});

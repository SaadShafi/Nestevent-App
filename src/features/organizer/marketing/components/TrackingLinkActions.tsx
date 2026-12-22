import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';

import { API_ENABLED, errorMessage, isApiError } from '@/api';
import { deleteTrackingLinkRemote, setTrackingLinkActive, updateTrackingLinkRemote, type OrgTrackingLink } from '@/api/ext/organizerBusiness';
import { BottomSheet, Button, ConfirmDialog, Icon, Input, ListRow, Select, useToast } from '@/components/ui';
import type { TrackingLink, TrackingSource } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { shareContent } from '@/lib/share';
import { useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { TRACKING_SOURCES } from './TrackingSourceLogo';

const CHANNEL_OPTIONS = (Object.keys(TRACKING_SOURCES) as TrackingSource[]).map((s) => ({ value: s, label: TRACKING_SOURCES[s].label }));

/** Explanation shown wherever deleting is blocked. */
export const DELETE_RULE = 'You can only delete this link if it has not generated any sales.';

const SHEET_GAP = 280; // let one modal finish closing before the next opens

/** Copy a tracking link's full URL with haptic + toast. */
export function useCopyTrackingLink() {
  const toast = useToast();
  return async (l: TrackingLink) => {
    // API: `url` is null (→ '') while the link is inactive or the server has no verified public origin.
    if (!l.url || (l as OrgTrackingLink).publishable === false) {
      haptic.error();
      toast('This link can’t be shared right now (inactive or not published yet).', 'error');
      return;
    }
    await Clipboard.setStringAsync(`https://${l.url}`);
    haptic.success();
    toast('Link copied', 'success');
  };
}

export function shareTrackingLink(l: TrackingLink) {
  if (!l.url) return;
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
  const [source, setSource] = useState<TrackingSource>('other');
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!link) return;
    setCurrent(link);
    setName(link.name);
    setSource(link.source);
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

  // API: the server says whether the link ever had a sale (`deletable`); offline: no sales yet.
  const canDelete = !!current && (API_ENABLED ? (current as OrgTrackingLink).deletable !== false : current.sales === 0);
  const active = (current as OrgTrackingLink | null)?.active !== false;

  const toggleActive = async () => {
    if (!current) return;
    try {
      await setTrackingLinkActive(current.id, !active);
      haptic.success();
      toast(active ? 'Tracking link deactivated' : 'Tracking link activated', 'success');
    } catch (e) {
      toast(errorMessage(e, 'Could not update the tracking link'), 'error');
    }
  };

  const saveName = async () => {
    if (!current) return;
    const clean = name.trim();
    if (!clean) {
      setError('Enter a link name');
      haptic.error();
      return;
    }
    if (API_ENABLED) {
      setSaving(true);
      try {
        await updateTrackingLinkRemote(current.id, { name: clean, source });
      } catch (e) {
        haptic.error();
        if (isApiError(e) && e.status === 409) setError('A link with this name already exists for this event');
        else toast(errorMessage(e, 'Could not update the tracking link'), 'error');
        return;
      } finally {
        setSaving(false);
      }
      haptic.success();
      toast('Tracking link updated', 'success');
      close();
      return;
    }
    updateTrackingLink(current.id, { name: clean });
    haptic.success();
    toast('Link name updated', 'success');
    close();
  };

  const confirmDelete = () => {
    if (!current) return;
    if (API_ENABLED) {
      const link = current;
      deleteTrackingLinkRemote(link.id).then(
        () => {
          haptic.success();
          toast('Tracking link deleted', 'success');
          onDeleted?.();
        },
        (e) => {
          haptic.error();
          // 409 TRACKING_LINK_HAS_SALES → deactivate instead.
          if (isApiError(e) && e.code === 'TRACKING_LINK_HAS_SALES') {
            toast(DELETE_RULE, 'error', {
              label: 'Deactivate',
              onPress: () => void setTrackingLinkActive(link.id, false).then(() => toast('Tracking link deactivated', 'success')),
            });
          } else toast(errorMessage(e, 'Could not delete the tracking link'), 'error');
        },
      );
      return;
    }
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
        <ListRow title={API_ENABLED ? 'Edit link' : 'Edit name'} icon="pencil-outline" onPress={() => then(() => setMode('rename'))} />
        {API_ENABLED ? (
          <ListRow
            title={active ? 'Deactivate' : 'Activate'}
            icon={active ? 'pause-circle-outline' : 'play-circle-outline'}
            onPress={() => {
              close();
              void toggleActive();
            }}
          />
        ) : null}
        <ListRow
          title="Delete"
          subtitle={canDelete ? undefined : DELETE_RULE}
          icon="trash-outline"
          danger={canDelete}
          style={!canDelete && styles.disabled}
          onPress={() => {
            if (!canDelete) {
              haptic.error();
              toast(DELETE_RULE, 'error', API_ENABLED && active && current ? { label: 'Deactivate', onPress: () => void toggleActive() } : undefined);
              return;
            }
            then(() => setMode('delete'));
          }}
        />
      </BottomSheet>

      <BottomSheet visible={mode === 'rename'} onClose={close} title={API_ENABLED ? 'Edit link' : 'Edit link name'}>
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
        {API_ENABLED ? (
          <Select outlined label="Channel" options={CHANNEL_OPTIONS} value={source} onChange={setSource} sheetTitle="Channel" />
        ) : null}
        <Button title="Save" variant="white" loading={saving} onPress={saveName} />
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

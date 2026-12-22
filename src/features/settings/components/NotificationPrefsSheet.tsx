import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { errorMessage, metaApi, type NotificationTypeInfoDto } from '@/api';
import { humanizeType, notificationPrefsApi, type NotificationPrefs } from '@/api/ext/guest';
import { AppText, BottomSheet, Button, ListRow, Toggle, useToast } from '@/components/ui';
import { useHasOrganization } from '@/features/organizer/organization/hasOrganization';
import { haptic } from '@/lib/haptics';
import { useAuthStore } from '@/store';
import { colors } from '@/theme';

/** Fallback list when GET /notifications/preferences doesn't return `types`. */
const DEFAULT_TYPES = [
  'ticket_confirmed',
  'event_reminder',
  'event_updated',
  'event_cancelled',
  'waitlist_offer',
  'message_received',
  'new_follower',
  'follow_request',
  'post_liked',
  'post_commented',
  'comment_replied',
];

/** API mode: GET/PATCH /notifications/preferences (M5) — push master switch + per-type opt-outs. */
export function NotificationPrefsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const toast = useToast();
  const setPushEnabled = useAuthStore((s) => s.setPushEnabled);
  const isOrganizer = useAuthStore((s) => s.role === 'organizer');
  const hasOrganization = useHasOrganization();
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [typeInfo, setTypeInfo] = useState<NotificationTypeInfoDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    setError(null);
    notificationPrefsApi
      .get()
      .then((p) => setPrefs({ pushEnabled: p.pushEnabled ?? true, notificationPrefs: p.notificationPrefs ?? {}, types: p.types }))
      .catch((e) => setError(errorMessage(e, 'Could not load your preferences')))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!visible) return;
    load();
    if (!typeInfo) metaApi.notificationTypes().then(setTypeInfo, () => undefined);
  }, [visible]);

  const save = async (patch: { pushEnabled?: boolean; notificationPrefs?: Record<string, boolean> }) => {
    if (!prefs) return;
    const before = prefs;
    setPrefs({ ...prefs, ...patch, notificationPrefs: { ...prefs.notificationPrefs, ...patch.notificationPrefs } });
    haptic.selection();
    try {
      const saved = await notificationPrefsApi.update(patch);
      if (saved && typeof saved === 'object' && 'notificationPrefs' in saved) setPrefs((p) => ({ ...p!, ...saved, types: p?.types ?? saved.types }));
      if (patch.pushEnabled !== undefined) setPushEnabled(patch.pushEnabled);
    } catch (e) {
      setPrefs(before);
      toast(errorMessage(e, 'Could not save your preferences'), 'error');
    }
  };

  // C6: hide reserved (`sent: false`) and admin-only types, and host alerts for accounts that don't host.
  const shown = (t: string) => {
    const info = typeInfo?.find((i) => i.type === t);
    return !info || (info.sent && info.audience !== 'admin' && (info.audience !== 'host' || isOrganizer || hasOrganization));
  };
  const types = (prefs?.types?.length ? prefs.types : DEFAULT_TYPES).filter(shown);

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Notification Preferences" scroll>
      {loading && !prefs ? (
        <ActivityIndicator color={colors.primary} style={styles.loading} />
      ) : error && !prefs ? (
        <View style={styles.center}>
          <AppText secondary center>
            {error}
          </AppText>
          <Button title="Try Again" variant="white" fullWidth={false} onPress={load} />
        </View>
      ) : prefs ? (
        <>
          <ListRow
            title="Push notifications"
            subtitle="Alerts on this and your other devices"
            icon="notifications-outline"
            iconBg="transparent"
            onPress={() => void save({ pushEnabled: !prefs.pushEnabled })}
            right={<Toggle value={prefs.pushEnabled} onValueChange={(v) => void save({ pushEnabled: v })} />}
          />
          <AppText variant="label" secondary style={styles.section}>
            Notify me about
          </AppText>
          {types.map((t) => {
            const on = prefs.notificationPrefs[t] !== false;
            return (
              <ListRow
                key={t}
                title={humanizeType(t)}
                onPress={() => void save({ notificationPrefs: { [t]: !on } })}
                right={<Toggle value={on} onValueChange={(v) => void save({ notificationPrefs: { [t]: v } })} />}
              />
            );
          })}
        </>
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  loading: { marginVertical: 32 },
  center: { alignItems: 'center', gap: 12, paddingVertical: 16 },
  section: { marginTop: 12, marginBottom: 4 },
});

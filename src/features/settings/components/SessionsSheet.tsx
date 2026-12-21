import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { authApi, errorMessage, saveTokens, unregisterPushDevice, type SessionDto } from '@/api';
import { AppText, BottomSheet, Button, ConfirmDialog, Icon, useToast } from '@/components/ui';
import { timeAgo } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

/** "iPhone · iOS app" style label from the session's user agent. */
function deviceLabel(s: SessionDto) {
  const ua = s.userAgent ?? '';
  const device = /iPad/i.test(ua) ? 'iPad' : /iPhone|iOS|Darwin|CFNetwork/i.test(ua) ? 'iPhone' : /Android/i.test(ua) ? 'Android' : /Mac/i.test(ua) ? 'Mac' : /Windows/i.test(ua) ? 'Windows PC' : 'Device';
  const app = /okhttp|Expo|CFNetwork|Darwin|ReactNative/i.test(ua) ? 'Nest app' : ua ? 'Browser' : '';
  return [device, app].filter(Boolean).join(' · ');
}

/** API mode: GET /auth/sessions, revoke one (DELETE /auth/sessions/:id), or sign out everywhere (POST /auth/logout-all). */
export function SessionsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const toast = useToast();
  const [sessions, setSessions] = useState<SessionDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);

  const load = () => {
    setError(null);
    authApi
      .sessions()
      .then((list) => setSessions(list.filter((s) => s.scope !== 'admin').sort((a, b) => Number(b.current) - Number(a.current) || +new Date(b.lastUsedAt ?? b.createdAt) - +new Date(a.lastUsedAt ?? a.createdAt))))
      .catch((e) => setError(errorMessage(e, 'Could not load your sessions')));
  };

  useEffect(() => {
    if (visible) load();
  }, [visible]);

  const revoke = async (s: SessionDto) => {
    setBusy(s.id);
    try {
      await authApi.revokeSession(s.id);
      haptic.success();
      setSessions((list) => list?.filter((x) => x.id !== s.id) ?? null);
      toast('Device signed out', 'success');
    } catch (e) {
      haptic.error();
      toast(errorMessage(e, 'Could not sign out that device'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const logoutAll = async () => {
    setBusy('all');
    try {
      await unregisterPushDevice();
      await authApi.logoutAll();
      haptic.success();
      onClose();
      // Every session is revoked, this one included — clearing the tokens signs the app out.
      await saveTokens(null);
    } catch (e) {
      haptic.error();
      toast(errorMessage(e, 'Could not sign out of all devices'), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Where You're Signed In" scroll>
      {!sessions && !error ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : null}
      {error && !sessions ? (
        <View style={styles.center}>
          <AppText secondary center>
            {error}
          </AppText>
          <Button title="Try Again" variant="white" fullWidth={false} onPress={load} />
        </View>
      ) : null}
      {sessions?.map((s) => (
        <View key={s.id} style={styles.row}>
          <View style={styles.icon}>
            <Icon name={/Android|iPhone|iPad|app/i.test(deviceLabel(s)) ? 'phone-portrait-outline' : 'laptop-outline'} size={20} color={colors.primary} />
          </View>
          <View style={styles.flex}>
            <AppText variant="title" numberOfLines={1}>
              {deviceLabel(s)}
            </AppText>
            <AppText variant="caption" secondary numberOfLines={1}>
              {s.current ? 'This device' : `Active ${timeAgo(s.lastUsedAt ?? s.createdAt)}`}
              {s.ip ? ` · ${s.ip}` : ''}
            </AppText>
          </View>
          {s.current ? null : (
            <Pressable onPress={() => void revoke(s)} disabled={!!busy} hitSlop={8} accessibilityRole="button" accessibilityLabel="Sign out this device">
              {busy === s.id ? <ActivityIndicator color={colors.danger} /> : <AppText variant="label" color={colors.danger}>Sign out</AppText>}
            </Pressable>
          )}
        </View>
      ))}
      {sessions ? (
        <Button title="Sign Out of All Devices" variant="outline" loading={busy === 'all'} onPress={() => setConfirmAll(true)} style={styles.all} />
      ) : null}
      <ConfirmDialog
        visible={confirmAll}
        onClose={() => setConfirmAll(false)}
        placement="bottom"
        title="Sign out everywhere?"
        message="You'll be signed out on every device, including this one."
        cancelLabel="Cancel"
        confirmLabel="Sign Out"
        confirmVariant="white"
        onConfirm={() => void logoutAll()}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { marginVertical: 32 },
  center: { alignItems: 'center', gap: 12, paddingVertical: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  icon: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  all: { marginTop: 12 },
});

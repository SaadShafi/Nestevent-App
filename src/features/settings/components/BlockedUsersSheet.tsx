import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { errorMessage, usersApi, type PublicUserDto } from '@/api';
import { AppText, Avatar, BottomSheet, Button, EmptyState, useToast } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { colors } from '@/theme';

/** API mode: GET /users/me/blocks + unblock (DELETE /users/:id/block). */
export function BlockedUsersSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const toast = useToast();
  const [users, setUsers] = useState<PublicUserDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = () => {
    setError(null);
    usersApi
      .blocks({ limit: 100 })
      .then((r) => setUsers(r.data))
      .catch((e) => setError(errorMessage(e, 'Could not load blocked accounts')));
  };

  useEffect(() => {
    if (visible) load();
  }, [visible]);

  const unblock = async (u: PublicUserDto) => {
    setBusy(u.id);
    try {
      await usersApi.unblock(u.id);
      haptic.success();
      setUsers((list) => list?.filter((x) => x.id !== u.id) ?? null);
      toast(`${u.displayName} unblocked`, 'success');
    } catch (e) {
      haptic.error();
      toast(errorMessage(e, 'Could not unblock'), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Blocked Accounts" scroll>
      {!users && !error ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : null}
      {error && !users ? (
        <View style={styles.center}>
          <AppText secondary center>
            {error}
          </AppText>
          <Button title="Try Again" variant="white" fullWidth={false} onPress={load} />
        </View>
      ) : null}
      {users && users.length === 0 ? <EmptyState icon="shield-checkmark-outline" title="No blocked accounts" message="People you block show up here." /> : null}
      {users?.map((u) => (
        <View key={u.id} style={styles.row}>
          <Avatar uri={u.avatar ?? ''} size={40} />
          <AppText variant="title" numberOfLines={1} style={styles.flex}>
            {u.displayName || `${u.firstName} ${u.lastName}`.trim()}
          </AppText>
          <Pressable onPress={() => void unblock(u)} disabled={!!busy} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Unblock ${u.displayName}`}>
            {busy === u.id ? <ActivityIndicator color={colors.primary} /> : <AppText variant="label" color={colors.primary}>Unblock</AppText>}
          </Pressable>
        </View>
      ))}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { marginVertical: 32 },
  center: { alignItems: 'center', gap: 12, paddingVertical: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
});

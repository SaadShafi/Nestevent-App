import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';

import { authApi, errorMessage, isApiError, type MeDto } from '@/api';
import { AppText, BottomSheet, Button, Icon, ListRow, useToast } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { isAppleSignInAvailable, signInWithApple, signInWithGoogle, SocialAuthError } from '@/lib/socialAuth';
import { colors } from '@/theme';

type Provider = 'google' | 'apple';
const NAME: Record<Provider, string> = { google: 'Google', apple: 'Apple' };

/** API mode: link Google / Apple to the signed-in account (POST /auth/social/{provider}/link). State from `MeDto.linkedProviders`. */
export function LinkedAccountsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const toast = useToast();
  const [linked, setLinked] = useState<Provider[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Provider | null>(null);
  const [appleAvailable, setAppleAvailable] = useState(false);

  const load = () => {
    setError(null);
    authApi
      .me()
      .then((me) => setLinked(me.linkedProviders ?? []))
      .catch((e) => setError(errorMessage(e, 'Could not load your linked accounts')));
  };

  useEffect(() => {
    if (!visible) return;
    load();
    void isAppleSignInAvailable().then(setAppleAvailable);
  }, [visible]);

  const link = async (provider: Provider) => {
    if (busy) return;
    setBusy(provider);
    try {
      let me: MeDto;
      if (provider === 'google') {
        const idToken = await signInWithGoogle();
        if (!idToken) return;
        me = await authApi.linkGoogle(idToken);
      } else {
        const c = await signInWithApple();
        if (!c) return;
        me = await authApi.linkApple(c.identityToken, { firstName: c.firstName, lastName: c.lastName });
      }
      haptic.success();
      setLinked(me.linkedProviders ?? [...(linked ?? []), provider]);
      toast(`${NAME[provider]} linked`, 'success');
    } catch (e) {
      haptic.error();
      if (e instanceof SocialAuthError) toast(e.message, 'error');
      else if (isApiError(e) && (e.code === 'GOOGLE_LOGIN_UNAVAILABLE' || e.code === 'APPLE_LOGIN_UNAVAILABLE')) toast(`${NAME[provider]} sign-in isn't enabled on the server yet`, 'error');
      // 409 PROVIDER_LINKED_ELSEWHERE: this Google / Apple account already belongs to another Nest user.
      else if (isApiError(e) && e.status === 409) toast(errorMessage(e, `This ${NAME[provider]} account is linked to another user`), 'error');
      else toast(errorMessage(e, `Could not link ${NAME[provider]}`), 'error');
    } finally {
      setBusy(null);
    }
  };

  // Apple sign-in exists only on iOS; still show it as linked when it was linked elsewhere.
  const providers: Provider[] = Platform.OS === 'ios' || linked?.includes('apple') ? ['apple', 'google'] : ['google'];

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Linked Accounts">
      {!linked && !error ? <ActivityIndicator color={colors.primary} style={styles.loading} /> : null}
      {error && !linked ? (
        <View style={styles.center}>
          <AppText secondary center>
            {error}
          </AppText>
          <Button title="Try Again" variant="white" fullWidth={false} onPress={load} />
        </View>
      ) : null}
      {linked
        ? providers.map((p) => {
            const isLinked = linked.includes(p);
            const canLink = !isLinked && (p === 'google' || appleAvailable);
            return (
              <ListRow
                key={p}
                title={NAME[p]}
                subtitle={isLinked ? `Sign in with ${NAME[p]}` : `Link to sign in with ${NAME[p]}`}
                icon={p === 'google' ? 'logo-google' : 'logo-apple'}
                iconBg="transparent"
                right={
                  isLinked ? (
                    <View style={styles.linked}>
                      <Icon name="checkmark-circle" size={16} color={colors.success} />
                      <AppText variant="label" color={colors.success}>
                        Linked
                      </AppText>
                    </View>
                  ) : canLink ? (
                    <Pressable onPress={() => void link(p)} disabled={!!busy} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Link ${NAME[p]}`}>
                      {busy === p ? <ActivityIndicator color={colors.primary} /> : <AppText variant="label" color={colors.primary}>Link</AppText>}
                    </Pressable>
                  ) : null
                }
              />
            );
          })
        : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  loading: { marginVertical: 32 },
  center: { alignItems: 'center', gap: 12, paddingVertical: 16 },
  linked: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});

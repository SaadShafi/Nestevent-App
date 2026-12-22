import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { API_ENABLED, CLIENT_VALIDATION, hasPendingAuthSteps, nextAuthRoute, serverFieldErrors, signInRemote } from '@/api';
import { AppText, Button, Divider, Input, NestLogo, Screen } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { isEmail, required } from '@/lib/validation';
import { hasOrganizationNow } from '@/features/organizer/organization/hasOrganization';
import { useAuthStore } from '@/store';
import { colors, fonts } from '@/theme';

import { AuthCard } from '../components/AuthCard';
import { Checkbox } from '../components/Checkbox';
import { SocialButton } from '../components/SocialButton';
import { useSocialSignIn } from '../useSocialSignIn';

export function LoginScreen() {
  const router = useRouter();
  const { role, signIn, browseMode, setBrowseMode } = useAuthStore();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const passwordRef = useRef<TextInput>(null);

  const [busy, setBusy] = useState(false);

  const routeByRole = (as = role) => {
    if (as === 'organizer') {
      // Returning organizers (already own an organization) never repeat organization setup.
      router.replace(hasOrganizationNow() ? '/(organizer)/(tabs)/home' : '/organizer/create-organization');
    } else {
      router.replace('/(guest)/(tabs)/home');
    }
  };

  const submit = () => {
    const next: typeof errors = {};
    if (CLIENT_VALIDATION) {
      if (!required(email)) next.email = 'Email is required';
      else if (!isEmail(email)) next.email = 'Enter a valid email address';
      if (!required(password)) next.password = 'Password is required';
    }
    setErrors(next);
    if (Object.keys(next).length) {
      haptic.error();
      return;
    }
    if (API_ENABLED) return void signInWithApi();
    haptic.success();
    signIn(email.trim());
    routeByRole();
  };

  const signInWithApi = async () => {
    setBusy(true);
    try {
      await signInRemote(email, password);
      haptic.success();
      // Unverified email / phone or new Terms → those screens first, then `/` routes by role.
      if (hasPendingAuthSteps()) router.replace(nextAuthRoute() as never);
      else routeByRole(useAuthStore.getState().role);
    } catch (e) {
      haptic.error();
      // Server-side validation: field messages under the fields; wrong credentials etc. under the password.
      const { fields, other } = serverFieldErrors(e, {}, 'Could not sign in', ['email', 'password'] as const);
      setErrors({ ...fields, password: fields.password ?? other });
    } finally {
      setBusy(false);
    }
  };

  const { run: social, busy: socialBusy } = useSocialSignIn((as) => routeByRole(as ?? role));

  /** X15: guest tabs without an account (Home loads the public feed); account-only actions come back here. */
  const explore = () => {
    haptic.light();
    if (browseMode && router.canGoBack()) return router.back();
    setBrowseMode(true);
    if (router.canDismiss()) router.dismissAll();
    router.replace('/(guest)/(tabs)/home');
  };

  const appleFirst = Platform.OS === 'ios';

  return (
    <Screen scroll keyboard glow edges={['top', 'bottom']}>
      <View style={styles.logo}>
        <NestLogo size={44} />
      </View>
      <AppText variant="heading" center numberOfLines={1} adjustsFontSizeToFit style={styles.title}>
        Sign in to your Account
      </AppText>
      <AppText variant="caption" center secondary style={styles.subtitle}>
        Enter your email and password to log in
      </AppText>

      <AuthCard>
        <Input
          dense
          label="Email Address"
          placeholder="Enter Your Email"
          value={email}
          onChangeText={(t) => {
            setEmail(t);
            if (errors.email) setErrors((e) => ({ ...e, email: undefined }));
          }}
          error={errors.email}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <Input
          dense
          ref={passwordRef}
          label="Password"
          placeholder="Enter Your Password"
          password
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            if (errors.password) setErrors((e) => ({ ...e, password: undefined }));
          }}
          error={errors.password}
          autoComplete="password"
          textContentType="password"
          returnKeyType="done"
          onSubmitEditing={submit}
        />

        <View style={styles.rememberRow}>
          <Checkbox dense checked={remember} onChange={setRemember} label="Remember me" />
          <Pressable onPress={() => router.push('/(auth)/forgot-password')} hitSlop={8}>
            <AppText variant="caption">Forgot Password ?</AppText>
          </Pressable>
        </View>

        <Button variant="white" title="Sign in" onPress={submit} loading={busy} />

        <Divider label="Or" spacing={20} />

        {appleFirst ? (
          <>
            <SocialButton provider="apple" loading={socialBusy === 'apple'} onPress={() => social('apple')} />
            <SocialButton provider="google" loading={socialBusy === 'google'} onPress={() => social('google')} />
          </>
        ) : (
          <>
            <SocialButton provider="google" loading={socialBusy === 'google'} onPress={() => social('google')} />
            <SocialButton provider="apple" loading={socialBusy === 'apple'} onPress={() => social('apple')} />
          </>
        )}

        <View style={styles.footer}>
          <AppText variant="caption" secondary>
            Don't Have An Account?{' '}
          </AppText>
          <Pressable onPress={() => router.push('/(auth)/register')} hitSlop={8}>
            <AppText variant="caption" color={colors.primary} style={styles.link}>
              Sign Up Now
            </AppText>
          </Pressable>
        </View>
      </AuthCard>

      <Pressable onPress={explore} hitSlop={10} style={styles.explore} accessibilityRole="button">
        <AppText variant="label" center>
          Explore without an account
        </AppText>
      </Pressable>
    </Screen>
  );
}

export default LoginScreen;

const styles = StyleSheet.create({
  logo: { alignItems: 'center', marginTop: 12, marginBottom: 12 },
  title: { marginBottom: 6 },
  subtitle: { marginBottom: 20 },
  rememberRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, marginTop: 4 },
  link: { fontFamily: fonts.semibold },
  footer: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 12, paddingBottom: 4 },
  explore: { paddingVertical: 16 },
});

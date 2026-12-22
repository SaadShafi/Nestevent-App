import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { API_ENABLED, CLIENT_VALIDATION, errorMessage, isApiError, nextAuthRoute, registerRemote, serverFieldErrors } from '@/api';
import { AppText, Button, Input, NestLogo, PhoneInput, Screen } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { isEmail, isPhone, isStrongPassword, PASSWORD_RULE_MESSAGE, required } from '@/lib/validation';
import { useAuthStore } from '@/store';
import { colors, fonts } from '@/theme';

import { AuthCard } from '../components/AuthCard';

type Errors = Partial<Record<'firstName' | 'lastName' | 'email' | 'phone' | 'password' | 'confirm', string>>;

export function RegisterScreen() {
  const router = useRouter();
  const signUp = useAuthStore((s) => s.signUp);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [countryCode, setCountryCode] = useState('+1');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  const lastRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);

  const clear = (k: keyof Errors) => {
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const submit = () => {
    const next: Errors = {};
    if (CLIENT_VALIDATION) {
      if (!required(firstName)) next.firstName = 'Required';
      if (!required(lastName)) next.lastName = 'Required';
      if (!required(email)) next.email = 'Email is required';
      else if (!isEmail(email)) next.email = 'Enter a valid email address';
      if (!required(phone)) next.phone = 'Phone number is required';
      else if (!isPhone(phone)) next.phone = 'Enter a valid phone number';
      if (!required(password)) next.password = 'Password is required';
      else if (!isStrongPassword(password)) next.password = PASSWORD_RULE_MESSAGE;
    }
    // The server never sees the confirmation field, so this one check stays in the app.
    if (confirm !== password) next.confirm = 'Passwords do not match';
    setErrors(next);
    if (Object.keys(next).length) {
      haptic.error();
      return;
    }
    const trimmedEmail = email.trim();
    if (API_ENABLED) return void registerWithApi(trimmedEmail);
    haptic.success();
    signUp({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: trimmedEmail,
      phone: `${countryCode} ${phone.trim()}`,
      displayName: `${firstName.trim()} ${lastName.trim()}`.trim(),
    });
    router.push({ pathname: '/(auth)/otp', params: { email: trimmedEmail, flow: 'register' } });
  };

  const registerWithApi = async (trimmedEmail: string) => {
    setBusy(true);
    try {
      await registerRemote({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: trimmedEmail,
        password,
        phone: `${countryCode}${phone.replace(/\D/g, '')}`,
      });
      haptic.success();
      // Email OTP → phone OTP → Terms gate → interests; steps the server doesn't require are skipped.
      router.push(nextAuthRoute('/(auth)/choose-interests') as never);
    } catch (e) {
      haptic.error();
      const msg = errorMessage(e, 'Could not create your account');
      const code = isApiError(e) ? e.code : '';
      if (code === 'VALIDATION_ERROR' || code === 'WEAK_PASSWORD') {
        const { fields, other } = serverFieldErrors(e, {}, msg, ['firstName', 'lastName', 'email', 'phone', 'password'] as const);
        setErrors(other ? { ...fields, email: fields.email ?? other } : fields);
      } else if (code === 'PHONE_TAKEN') setErrors({ phone: 'This number is already verified on another account' });
      else if (/PHONE/.test(code)) setErrors({ phone: msg });
      else setErrors({ email: msg });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll keyboard glow edges={['top', 'bottom']}>
      <View style={styles.logo}>
        <NestLogo size={44} />
      </View>
      <AppText variant="heading" center numberOfLines={1} adjustsFontSizeToFit style={styles.title}>
        Sign Up To Create Account
      </AppText>
      <AppText variant="caption" center secondary style={styles.subtitle}>
        Create An account experience accordingly
      </AppText>

      <AuthCard>
        <View style={styles.row}>
          <Input
          dense
            label="First Name"
            placeholder="Enter"
            value={firstName}
            onChangeText={(t) => {
              setFirstName(t);
              clear('firstName');
            }}
            error={errors.firstName}
            autoComplete="given-name"
            textContentType="givenName"
            autoCapitalize="words"
            returnKeyType="next"
            onSubmitEditing={() => lastRef.current?.focus()}
            containerStyle={styles.half}
          />
          <Input
          dense
            ref={lastRef}
            label="Last Name"
            placeholder="Enter"
            value={lastName}
            onChangeText={(t) => {
              setLastName(t);
              clear('lastName');
            }}
            error={errors.lastName}
            autoComplete="family-name"
            textContentType="familyName"
            autoCapitalize="words"
            returnKeyType="next"
            onSubmitEditing={() => emailRef.current?.focus()}
            containerStyle={styles.half}
          />
        </View>
        <Input
          dense
          ref={emailRef}
          label="Email Address"
          placeholder="Enter Your Email"
          value={email}
          onChangeText={(t) => {
            setEmail(t);
            clear('email');
          }}
          error={errors.email}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="next"
          blurOnSubmit={false}
        />
        <PhoneInput
          dense
          label="Phone Number"
          value={phone}
          onChangeText={(t) => {
            setPhone(t);
            clear('phone');
          }}
          error={errors.phone}
          countryCode={countryCode}
          onCountryChange={setCountryCode}
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <Input
          dense
          ref={passwordRef}
          label="Password"
          placeholder="Enter Password"
          password
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            clear('password');
          }}
          error={errors.password}
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="next"
          onSubmitEditing={() => confirmRef.current?.focus()}
        />
        <Input
          dense
          ref={confirmRef}
          label="Confirm Password"
          placeholder="Confirm Password"
          password
          value={confirm}
          onChangeText={(t) => {
            setConfirm(t);
            clear('confirm');
          }}
          error={errors.confirm}
          autoComplete="new-password"
          textContentType="newPassword"
          returnKeyType="done"
          onSubmitEditing={submit}
        />

        <Button variant="white" title="Sign Up" onPress={submit} loading={busy} style={styles.cta} />

        <View style={styles.footer}>
          <AppText variant="caption" secondary>
            I Already Have An Account{' '}
          </AppText>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(auth)/login'))}
            hitSlop={8}>
            <AppText variant="caption" color={colors.primary} style={styles.link}>
              Sign In
            </AppText>
          </Pressable>
        </View>
      </AuthCard>
    </Screen>
  );
}

export default RegisterScreen;

const styles = StyleSheet.create({
  logo: { alignItems: 'center', marginTop: 12, marginBottom: 12 },
  title: { marginBottom: 6 },
  subtitle: { marginBottom: 20 },
  row: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  cta: { marginTop: 8 },
  link: { fontFamily: fonts.semibold },
  footer: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 16, paddingBottom: 4 },
});

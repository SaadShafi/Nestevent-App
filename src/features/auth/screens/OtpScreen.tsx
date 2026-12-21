import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, applyProfile, authApi, completeAuthStep, errorMessage, isApiError, nextAuthRoute } from '@/api';
import type { MeDto } from '@/api';
import { AppText, Button, Header, Screen, useToast } from '@/components/ui';
import { useAuthStore } from '@/store';
import { haptic } from '@/lib/haptics';
import { colors } from '@/theme';

import { OtpInput } from '../components/OtpInput';

/** Server resend cooldown (AUTH-05: 60 s between sends). */
const RESEND_SECONDS = 60;
/**
 * Code length: 4 (`/meta/contract → otpLength.user`; the server rejects any other length with
 * "code must be 4 digits"). Override with EXPO_PUBLIC_OTP_LENGTH only if the backend changes it.
 */
const CODE_LENGTH = Number(process.env.EXPO_PUBLIC_OTP_LENGTH) || 4;

/**
 * 4-digit code entry for three flows:
 * - `register` — verify the email address (POST /auth/verify-email)
 * - `phone`    — verify the signed-in user's phone by SMS (A3: /auth/phone/* with purpose `link`)
 * - `reset`    — forgot password; exchanges the code for a reset token
 */
export function OtpScreen() {
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ email?: string; phone?: string; flow?: string }>();
  const isReset = params.flow === 'reset';
  const isPhone = params.flow === 'phone';
  const target = (isPhone ? params.phone : params.email) ?? '';

  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  /** SMS provider down / number blocked — let the user carry on and verify later from settings. */
  const [canSkip, setCanSkip] = useState(false);
  /** Forgot-password targets a phone number ("+1 555…"); registration targets the email. */
  const resetTarget = /@/.test(target) ? { email: target } : { phone: target.replace(/[^\d+]/g, '') };
  const [seconds, setSeconds] = useState(isPhone ? 0 : RESEND_SECONDS);

  useEffect(() => {
    if (seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);

  const sendPhoneCode = async () => {
    try {
      const r = await authApi.sendPhoneOtp(target, 'link');
      setSeconds(r.cooldownSeconds || RESEND_SECONDS);
      setError(undefined);
      // Outside production the server returns the code when SMS isn't configured.
      if (__DEV__ && r.devCode) toast(`Dev code: ${r.devCode}`, 'success');
      return true;
    } catch (e) {
      const c = isApiError(e) ? e.code : '';
      if (c === 'PHONE_TAKEN') setError('This number is already verified on another account.');
      else setError(errorMessage(e, 'Could not send the SMS code'));
      if (isApiError(e) && (e.status >= 500 || c === 'PHONE_TAKEN' || c === 'SMS_PROVIDER_UNAVAILABLE')) setCanSkip(true);
      if (isApiError(e) && e.code === 'OTP_COOLDOWN') {
        const retry = Number((e.details as { retryAfterSeconds?: number })?.retryAfterSeconds);
        if (Number.isFinite(retry)) setSeconds(retry);
      }
      return false;
    }
  };

  // The phone code is sent when this screen opens (email codes are sent by /auth/register itself).
  const sentOnce = useRef(false);
  useEffect(() => {
    if (!isPhone || !API_ENABLED || sentOnce.current || !target) return;
    sentOnce.current = true;
    void sendPhoneCode();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPhone, target]);

  const resend = async () => {
    haptic.light();
    if (API_ENABLED) {
      try {
        if (isPhone) {
          if (!(await sendPhoneCode())) return;
        } else if (isReset) await authApi.forgotPassword(resetTarget);
        else {
          const r = await authApi.resendVerification(target);
          if (r.cooldownSeconds) setSeconds(r.cooldownSeconds);
        }
      } catch (e) {
        toast(errorMessage(e, 'Could not resend the code'), 'error');
        return;
      }
    }
    if (!isPhone) setSeconds(RESEND_SECONDS);
    setCode('');
    toast(`A new code was sent to ${target || 'you'}`, 'success');
  };

  const ready = code.length === CODE_LENGTH;

  const goNext = () => router.replace(nextAuthRoute('/(auth)/choose-interests') as never);

  const skipPhone = () => {
    completeAuthStep('phone');
    goNext();
  };

  const submit = async () => {
    if (!ready) return;
    if (API_ENABLED) {
      setBusy(true);
      setError(undefined);
      try {
        if (isReset) {
          const { resetToken } = await authApi.verifyResetCode(resetTarget, code);
          haptic.success();
          router.push({ pathname: '/(auth)/set-new-password', params: { token: resetToken } });
        } else if (isPhone) {
          const r = await authApi.verifyPhoneOtp(target, code, 'link');
          if (r.user) applyProfile(r.user as MeDto);
          haptic.success();
          completeAuthStep('phone');
          goNext();
        } else {
          await authApi.verifyEmail(target, code);
          haptic.success();
          useAuthStore.setState({ pendingEmail: null });
          completeAuthStep('email');
          goNext();
        }
      } catch (e) {
        haptic.error();
        const c = isApiError(e) ? e.code : '';
        setError(c === 'PHONE_TAKEN' ? 'This number is already verified on another account.' : errorMessage(e, 'Invalid or expired code'));
        setCode('');
      } finally {
        setBusy(false);
      }
      return;
    }
    haptic.success();
    if (isReset) router.push('/(auth)/set-new-password');
    else router.push('/(auth)/choose-interests');
  };

  return (
    <Screen
      keyboard
      glow
      edges={['top', 'bottom']}
      footer={<Button variant="white" title="Continue" onPress={submit} disabled={!ready} loading={busy} />}>
      <Header title={isPhone ? 'Verify Your Phone' : 'Enter The Code'} />
      <AppText variant="heading" center style={styles.title}>
        We have sent you a{'\n'}verification code to
      </AppText>
      <AppText variant="caption" center secondary style={styles.target}>
        {isReset || isPhone ? 'Phone Number' : 'Email Address'}: {target}
      </AppText>

      <View style={styles.otp}>
        <OtpInput value={code} onChange={setCode} length={CODE_LENGTH} />
      </View>
      {error ? (
        <AppText variant="caption" center color={colors.danger} style={styles.error}>
          {error}
        </AppText>
      ) : null}

      {seconds > 0 ? (
        <AppText variant="caption" center secondary>
          You can request code again in {seconds} s
        </AppText>
      ) : (
        <Pressable onPress={resend} hitSlop={8} style={styles.resend} accessibilityRole="button">
          <AppText variant="captionMedium" center color={colors.primary}>
            {isPhone && !sentOnce.current ? 'Send code' : 'Resend code'}
          </AppText>
        </Pressable>
      )}
      {isPhone && canSkip ? (
        <Pressable onPress={skipPhone} hitSlop={8} style={styles.skip} accessibilityRole="button">
          <AppText variant="caption" center secondary>
            Skip for now
          </AppText>
        </Pressable>
      ) : null}
    </Screen>
  );
}

export default OtpScreen;

const styles = StyleSheet.create({
  title: { marginTop: 8, marginBottom: 24, paddingHorizontal: 12 },
  target: { marginBottom: 32 },
  otp: { marginBottom: 32 },
  resend: { alignSelf: 'center' },
  skip: { alignSelf: 'center', marginTop: 16 },
  error: { marginTop: -20, marginBottom: 16 },
});

import { BlurView } from 'expo-blur';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, Button, Input } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { colors, layout, radius } from '@/theme';

type Props = {
  password: string;
  onUnlock: () => void;
  onCancel: () => void;
  /** Server check (API mode): resolve to an error message, or undefined when the password was accepted. */
  verify?: (value: string) => Promise<string | undefined>;
};

/**
 * Figma "View Event - Password Protected": the event page is blurred behind a bottom card asking for the
 * event password (Cancel / Unlock Event).
 */
export function PasswordGate({ password, onUnlock, onCancel, verify }: Props) {
  const insets = useSafeAreaInsets();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const unlock = async () => {
    if (verify) {
      setBusy(true);
      const message = await verify(value.trim());
      setBusy(false);
      if (message) {
        haptic.error();
        setError(message);
        return;
      }
      haptic.success();
      onUnlock();
      return;
    }
    if (value.trim() !== password) {
      haptic.error();
      setError('Incorrect password');
      return;
    }
    haptic.success();
    onUnlock();
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      {Platform.OS === 'ios' ? <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} /> : null}
      <View style={[StyleSheet.absoluteFill, styles.dim]} />
      <KeyboardAvoidingView behavior="padding" style={styles.kav}>
        <View style={[styles.card, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <AppText variant="h2" center>
            Password Protected
          </AppText>
          <AppText variant="caption" center style={styles.copy}>
            Enter the event password to view this event and buy tickets.
          </AppText>
          <Input
            placeholder="Event Password"
            value={value}
            onChangeText={(t) => {
              setValue(t);
              if (error) setError(undefined);
            }}
            password
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={unlock}
            error={error}
          />
          <View style={styles.actions}>
            <Button title="Cancel" variant="outline" style={styles.flex} onPress={onCancel} />
            <Button title="Unlock Event" variant="white" style={styles.flex} onPress={unlock} loading={busy} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dim: { backgroundColor: Platform.OS === 'ios' ? 'rgba(11,11,12,0.45)' : 'rgba(11,11,12,0.88)' },
  kav: { flex: 1, justifyContent: 'flex-end' },
  card: {
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    paddingHorizontal: layout.screenPadding,
    paddingTop: 22,
  },
  copy: { marginTop: 10, marginBottom: 18, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 12, marginTop: 4 },
});

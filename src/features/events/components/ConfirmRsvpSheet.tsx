import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { CLIENT_VALIDATION } from '@/api/config';
import { AppText, BottomSheet, Button, Icon, Input } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { isEmail, isPhone } from '@/lib/validation';
import { useAuthStore } from '@/store';
import { colors } from '@/theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  onConfirm: (entry: { email: string; phone: string; marketingOptIn: boolean }) => void;
};

/** Figma "View Event - Confirm RSVP": email + phone shared with the organizer, marketing opt-in, Cancel / Confirm RSVP. */
export function ConfirmRsvpSheet({ visible, onClose, onConfirm }: Props) {
  const user = useAuthStore((s) => s.user);
  const [email, setEmail] = useState(user.email);
  const [phone, setPhone] = useState(user.phone);
  const [optIn, setOptIn] = useState(true);
  const [errors, setErrors] = useState<{ email?: string; phone?: string }>({});

  // Prefill from the profile each time the sheet opens.
  useEffect(() => {
    if (!visible) return;
    setEmail(user.email);
    setPhone(user.phone);
    setErrors({});
  }, [visible, user.email, user.phone]);

  const confirm = () => {
    const e: typeof errors = {};
    // API mode: POST /orders/rsvp validates the contact and its message is shown by the event page.
    if (CLIENT_VALIDATION) {
      if (!isEmail(email)) e.email = 'Enter a valid email';
      if (!isPhone(phone)) e.phone = 'Enter a valid phone number';
    }
    setErrors(e);
    if (Object.keys(e).length) {
      haptic.error();
      return;
    }
    onConfirm({ email: email.trim(), phone: phone.trim(), marketingOptIn: optIn });
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} handle={false} closeButton={false}>
      <AppText variant="h1" center style={styles.title}>
        Confirm RSVP
      </AppText>
      <AppText center style={styles.copy}>
        Your email and phone number will be shared with the event organizer.
      </AppText>
      <Input
        placeholder="Email"
        value={email}
        onChangeText={(t) => (setEmail(t), errors.email && setErrors({ ...errors, email: undefined }))}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        error={errors.email}
      />
      <Input
        placeholder="Phone Number"
        value={phone}
        onChangeText={(t) => (setPhone(t), errors.phone && setErrors({ ...errors, phone: undefined }))}
        keyboardType="phone-pad"
        error={errors.phone}
      />
      <Pressable
        onPress={() => {
          haptic.selection();
          setOptIn((v) => !v);
        }}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: optIn }}
        style={styles.optIn}>
        <View style={[styles.box, optIn && styles.boxOn]}>{optIn ? <Icon name="checkmark" size={13} color={colors.black} /> : null}</View>
        <AppText variant="caption">I agree to receive marketing updates from the organizer</AppText>
      </Pressable>
      <View style={styles.actions}>
        <Button title="Cancel" variant="outline" style={styles.flex} onPress={onClose} />
        <Button title="Confirm RSVP" variant="white" style={styles.flex} onPress={confirm} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  title: { marginTop: 8 },
  copy: { marginTop: 10, marginBottom: 18, lineHeight: 20, paddingHorizontal: 8 },
  optIn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 2, marginBottom: 18 },
  box: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: colors.textMuted, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.white, borderColor: colors.white },
  actions: { flexDirection: 'row', gap: 12, marginBottom: 8 },
});

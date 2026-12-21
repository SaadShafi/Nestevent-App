import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { CHECK_GREEN } from '@/components/ticketing';
import { AppText, Button, Header, Icon, Input, Screen, useToast } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

import { useSetupStep } from '../../shared/useEventSetup';
import { useBusy } from '../../event-wizard/useBusy';
import { useEventSetup } from '../../event-wizard/useRemoteSetup';
import { MissingEvent } from './CustomFeesScreen';

export const DEFAULT_CONFIRMATION = 'Thank you for your purchase!\n\nYour tickets are waiting in My Tickets.';
const MAX = 1000;

/** First paragraph = headline, the rest = body (how the success screen and the preview render it). */
export function splitConfirmation(message: string) {
  const [head = '', ...rest] = message.trim().split(/\n\s*\n|\n/);
  return { title: head.trim(), body: rest.join(' ').replace(/\s+/g, ' ').trim() };
}

/** Figma "Confirmation Message" — message field with a live preview of the post-purchase screen. */
export function ConfirmationMessageScreen({ eventId }: { eventId?: string } = {}) {
  const toast = useToast();
  const { checkout, patchCheckout, missing } = useEventSetup(eventId);
  const { wizard, finish } = useSetupStep('confirmation', eventId);
  const [message, setMessage] = useState(checkout.confirmationMessage);
  const [saving, run] = useBusy();

  if (missing) return <MissingEvent title="Confirmation Message" />;

  const preview = splitConfirmation(message || DEFAULT_CONFIRMATION);

  const save = async () => {
    if (!(await patchCheckout({ confirmationMessage: message.trim() }))) return;
    haptic.success();
    if (!wizard) toast('Confirmation message saved', 'success');
    finish();
  };

  return (
    <Screen scroll keyboard footer={<Button title={wizard ? 'Save & Continue' : 'Save Message'} variant="white" loading={saving} onPress={() => run(save)} />}>
      <Header title="Confirmation Message" />
      <AppText secondary style={styles.intro}>
        Set a custom message to be shown to attendees after a successful ticket purchase or RSVP.
      </AppText>

      <Input
        label="Message"
        placeholder={DEFAULT_CONFIRMATION}
        value={message}
        onChangeText={setMessage}
        multiline
        maxLength={MAX}
        showCounter
      />

      <View style={styles.preview}>
        <View style={styles.previewHead}>
          <Icon name="eye-outline" size={20} color={colors.text} />
          <AppText variant="label">Preview</AppText>
        </View>
        <View style={styles.badge}>
          <Icon name="checkmark-sharp" size={44} color={CHECK_GREEN} />
        </View>
        <AppText variant="h1" center style={styles.title}>
          {preview.title}
        </AppText>
        {preview.body ? (
          <AppText variant="caption" secondary center style={styles.body}>
            {preview.body}
          </AppText>
        ) : null}
      </View>
    </Screen>
  );
}

export default ConfirmationMessageScreen;

const styles = StyleSheet.create({
  intro: { marginTop: 4, marginBottom: 20, lineHeight: 21 },
  preview: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: 16, paddingBottom: 28, marginTop: 8, alignItems: 'center' },
  previewHead: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', marginBottom: 14 },
  badge: { width: 86, height: 86, borderRadius: 43, backgroundColor: 'rgba(109,179,63,0.22)', alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  title: { fontSize: 22, lineHeight: 28, marginHorizontal: 30 },
  body: { marginTop: 12, fontSize: 13, lineHeight: 18, marginHorizontal: 20 },
});

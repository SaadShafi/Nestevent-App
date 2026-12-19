import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';

import { AppText, Header, Screen } from '@/components/ui';
import { useEvent } from '@/hooks/useEvent';
import { colors, fonts } from '@/theme';

/**
 * Figma "RSVP Confirmed". The design has no button: per the prototype a tap anywhere (or back) returns
 * to the event, which now shows "You're going" with Cancel RSVP.
 */
export function RsvpConfirmedScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const back = () => (router.canGoBack() ? router.back() : router.replace(`/event/${id}`));

  return (
    <Screen>
      <Header onBack={back} />
      <Pressable onPress={back} style={styles.center} accessibilityRole="button" accessibilityLabel="Back to event">
        <AppText center style={styles.title}>
          RSVP{'\n'}confirmed!
        </AppText>
        <AppText center style={styles.body}>
          You're on the guest list for {event?.title ?? 'this event'}
        </AppText>
      </Pressable>
    </Screen>
  );
}

export default RsvpConfirmedScreen;

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 60, paddingBottom: 80 },
  title: { fontFamily: fonts.semibold, fontSize: 34, lineHeight: 38, color: colors.text },
  body: { marginTop: 10, fontFamily: fonts.light, fontSize: 14, lineHeight: 18, color: '#E3E0E0' },
});

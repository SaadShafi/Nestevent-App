import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppText, Button, EmptyState, Header, Screen } from '@/components/ui';
import { useEvent } from '@/hooks/useEvent';
import { haptic } from '@/lib/haptics';
import { useCartStore } from '@/store';
import { colors } from '@/theme';

/** Modal route: own SafeAreaProvider (see CartScreen). */
export function EventTermsScreen() {
  return (
    <SafeAreaProvider>
      <EventTermsBody />
    </SafeAreaProvider>
  );
}

/**
 * Figma "Terms of Service" — the event's own terms, shown before the order is placed.
 * "Accept & Continue" records acceptance; Checkout then completes the order.
 */
function EventTermsBody() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const acceptTerms = useCartStore((s) => s.acceptTerms);
  const terms = event?.checkout?.termsOfService?.trim();

  if (!event || !terms) {
    return (
      <Screen>
        <Header title="Terms of Service" />
        <EmptyState icon="document-text-outline" title="No terms for this event" />
      </Screen>
    );
  }

  // "1. Ticket Use" style headings render bold, like the Figma list.
  const paragraphs = terms.split(/\n\s*\n/);

  return (
    <Screen
      scroll
      edges={['top']}
      footer={
        <Button
          title="Accept & Continue"
          variant="white"
          onPress={() => {
            haptic.success();
            acceptTerms(event.id);
            router.back();
          }}
        />
      }>
      <Header title="Terms of Service" style={styles.header} />
      <AppText variant="h1" style={styles.title}>
        Event Terms of Service
      </AppText>
      {paragraphs.map((p, i) => {
        const [first = '', ...rest] = p.split('\n');
        const heading = /^\d+\.\s/.test(first) && rest.length > 0;
        return (
          <AppText key={i} style={styles.para}>
            {heading ? (
              <>
                <AppText variant="bodyMedium">{first}</AppText>
                {'\n'}
                <AppText color={colors.textSecondary}>{rest.join('\n')}</AppText>
              </>
            ) : (
              <AppText color={colors.textSecondary}>{p}</AppText>
            )}
          </AppText>
        );
      })}
    </Screen>
  );
}

export default EventTermsScreen;

const styles = StyleSheet.create({
  header: { marginTop: 8 },
  title: { marginTop: 4, marginBottom: 14 },
  para: { marginBottom: 14, lineHeight: 21 },
});

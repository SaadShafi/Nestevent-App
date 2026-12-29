import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { CLIENT_VALIDATION } from '@/api/config';
import { AppText, Button, EmptyState, Header, Screen, useToast } from '@/components/ui';
import { useEvent } from '@/hooks/useEvent';
import { haptic } from '@/lib/haptics';
import { useCartStore, type CheckoutAnswers } from '@/store';

import { CheckoutQuestionsForm, validateAnswers } from '../components/CheckoutQuestionsForm';
import { CheckoutSteps } from '../components/CheckoutSteps';

/** Modal route: own SafeAreaProvider (see CartScreen). */
export function AdditionalInfoScreen() {
  return (
    <SafeAreaProvider>
      <AdditionalInfoBody />
    </SafeAreaProvider>
  );
}

/** Figma "Additional Information" (step 2) — the organizer's checkout questions, then Continue to Payment. */
function AdditionalInfoBody() {
  const router = useRouter();
  const toast = useToast();
  // `from=checkout`: opened from Checkout to fix answers — go back to that Checkout instead of stacking a second one.
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const event = useEvent(id);
  const saved = useCartStore((s) => s.answers);
  const setSaved = useCartStore((s) => s.setAnswers);
  const [answers, setAnswers] = useState<CheckoutAnswers>(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});

  if (!event) {
    return (
      <Screen>
        <Header title="Additional Information" left="close" />
        <EmptyState icon="alert-circle-outline" title="Event not found" />
      </Screen>
    );
  }

  const questions = event.checkout?.questions ?? [];

  const next = () => {
    // API mode: the order call validates the answers (ANSWERS_REQUIRED / INVALID_ANSWER) and brings the buyer back here.
    const errs = CLIENT_VALIDATION ? validateAnswers(questions, answers) : {};
    setErrors(errs);
    if (Object.keys(errs).length) {
      haptic.error();
      toast('Answer the required questions', 'error');
      return;
    }
    setSaved(answers);
    haptic.medium();
    if (from === 'checkout' && router.canGoBack()) router.back();
    else router.push(`/event/${event.id}/checkout`);
  };

  return (
    <Screen scroll keyboard edges={['top']} footer={<Button title="Continue to Payment" onPress={next} />}>
      <Header title="Additional Information" left="close" style={styles.header} />
      <CheckoutSteps current={2} />

      <AppText variant="display" style={styles.title}>
        Additional Information
      </AppText>
      <AppText style={styles.intro}>Please provide the following information to complete your ticket purchase.</AppText>

      <CheckoutQuestionsForm
        questions={questions}
        answers={answers}
        errors={errors}
        onFileError={(m) => toast(m, 'error')}
        onChange={(qid, a) => {
          setAnswers((prev) => ({ ...prev, [qid]: a }));
          if (errors[qid]) setErrors(({ [qid]: _removed, ...rest }) => rest);
        }}
      />
    </Screen>
  );
}

export default AdditionalInfoScreen;

const styles = StyleSheet.create({
  header: { marginTop: 8 },
  title: { fontSize: 26, lineHeight: 32, marginTop: 6 },
  intro: { marginTop: 8, marginBottom: 26, lineHeight: 20 },
});

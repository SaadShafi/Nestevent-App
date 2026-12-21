import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { StatusPill } from '@/components/ticketing';
import { AppText, Button, ConfirmDialog, EmptyState, Header, Icon, Screen } from '@/components/ui';
import type { CheckoutQuestion, CheckoutQuestionKind } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

import { editorParams, useSetupStep } from '../../shared/useEventSetup';
import { useEventSetup } from '../../event-wizard/useRemoteSetup';
import { MissingEvent } from './CustomFeesScreen';

export const QUESTION_KIND_LABEL: Record<CheckoutQuestionKind, string> = {
  text: 'Text Input',
  single: 'Single Select',
  multi: 'Multi-Select',
  file: 'File Upload',
};

/** Figma "Checkout Questions" — question cards with edit / delete and a Required / Optional pill. */
export function CheckoutQuestionsScreen({ eventId }: { eventId?: string } = {}) {
  const router = useRouter();
  const { checkout, patchCheckout, missing } = useEventSetup(eventId);
  const { wizard, footerLabel, finish } = useSetupStep('checkout-questions', eventId);
  const [pendingDelete, setPendingDelete] = useState<CheckoutQuestion | null>(null);
  const questions = checkout.questions;

  const openForm = (id?: string) => router.push({ pathname: '/organizer/create-event/checkout-question', params: editorParams(eventId, { id }) });

  if (missing) return <MissingEvent title="Checkout Questions" />;

  return (
    <Screen scroll footer={wizard ? <Button title={footerLabel} variant="white" onPress={finish} /> : undefined}>
      <Header title="Checkout Questions" />
      <AppText secondary style={styles.intro}>
        Add custom questions to collect additional information during ticket checkout.
      </AppText>
      <Button title="+ Add Question" variant="white" onPress={() => openForm()} style={styles.add} />

      {questions.length === 0 ? (
        <EmptyState icon="help-circle-outline" title="No questions yet" message="Guests answer these in the Information step before paying." />
      ) : null}

      {questions.map((q) => (
        <View key={q.id} style={styles.card}>
          <View style={styles.top}>
            <AppText variant="title" style={styles.flex} numberOfLines={2}>
              {q.question}
            </AppText>
            <Pressable onPress={() => openForm(q.id)} hitSlop={8} accessibilityLabel={`Edit ${q.question}`}>
              <Icon name="pencil-outline" size={17} color={colors.text} />
            </Pressable>
            <Pressable onPress={() => setPendingDelete(q)} hitSlop={8} accessibilityLabel={`Delete ${q.question}`}>
              <Icon name="trash" size={18} color={colors.danger} />
            </Pressable>
          </View>
          <View style={styles.bottom}>
            <AppText variant="caption" secondary style={styles.flex}>
              {QUESTION_KIND_LABEL[q.kind]}
              {(q.kind === 'single' || q.kind === 'multi') && q.options.length ? ` · ${q.options.length} options` : ''}
            </AppText>
            <StatusPill label={q.required ? 'Required' : 'Optional'} tone="primary" />
          </View>
        </View>
      ))}

      <ConfirmDialog
        visible={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        title="Delete question?"
        message={pendingDelete ? `"${pendingDelete.question}" will be removed from checkout.` : undefined}
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={() => {
          if (!pendingDelete) return;
          haptic.medium();
          patchCheckout({ questions: questions.filter((x) => x.id !== pendingDelete.id) });
        }}
      />
    </Screen>
  );
}

export default CheckoutQuestionsScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { marginTop: 4, marginBottom: 20, lineHeight: 21 },
  add: { marginBottom: 20 },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, paddingHorizontal: 16, paddingVertical: 18, marginBottom: 14, gap: 12 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});

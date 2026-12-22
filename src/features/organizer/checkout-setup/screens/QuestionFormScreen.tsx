import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { CLIENT_VALIDATION } from '@/api/config';
import { AppText, Button, Header, Icon, Input, Screen, Toggle, useToast, type IoniconName } from '@/components/ui';
import type { CheckoutQuestion, CheckoutQuestionKind } from '@/data/types';
import { uid } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

import { useBusy } from '../../event-wizard/useBusy';
import { useEventSetup } from '../../event-wizard/useRemoteSetup';

const KINDS: { kind: CheckoutQuestionKind; label: string; icon: IoniconName }[] = [
  { kind: 'text', label: 'Text\nInput', icon: 'text' },
  { kind: 'single', label: 'Single\nSelect', icon: 'radio-button-on' },
  { kind: 'multi', label: 'Multi\nSelect', icon: 'checkbox' },
  { kind: 'file', label: 'File\nUpload', icon: 'cloud-upload' },
];

/** Figma "Add Question": question, 4-way type grid, options (single / multi), Required switch. `?id` edits. */
export function QuestionFormScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id, eventId } = useLocalSearchParams<{ id?: string; eventId?: string }>();
  const { checkout, patchCheckout } = useEventSetup(eventId);
  const existing = checkout.questions.find((q) => q.id === id);

  const [text, setText] = useState(existing?.question ?? '');
  const [kind, setKind] = useState<CheckoutQuestionKind>(existing?.kind ?? 'single');
  const [options, setOptions] = useState<string[]>(existing?.options.length ? existing.options : ['', '']);
  const [required, setRequired] = useState(existing?.required ?? true);
  const [errors, setErrors] = useState<{ text?: string; options?: string }>({});
  const isSelect = kind === 'single' || kind === 'multi';

  const [saving, run] = useBusy();
  const save = async () => {
    const e: typeof errors = {};
    const clean = options.map((o) => o.trim()).filter(Boolean);
    if (CLIENT_VALIDATION) {
      if (!text.trim()) e.text = 'Enter the question';
      if (isSelect && clean.length < 2) e.options = 'Add at least two options';
      else if (isSelect && new Set(clean.map((o) => o.toLowerCase())).size !== clean.length) e.options = 'Options must be unique';
    }
    setErrors(e);
    if (Object.keys(e).length) {
      haptic.error();
      return;
    }
    const q: CheckoutQuestion = { id: existing?.id ?? uid('q'), kind, question: text.trim(), options: isSelect ? clean : [], required };
    const list = checkout.questions;
    if (!(await patchCheckout({ questions: existing ? list.map((x) => (x.id === q.id ? q : x)) : [...list, q] }))) return;
    haptic.success();
    toast(existing ? 'Question updated' : 'Question added', 'success');
    router.back();
  };

  return (
    <Screen scroll keyboard footer={<Button title="Save Question" variant="white" loading={saving} onPress={() => run(save)} />}>
      <Header title={existing ? 'Edit Question' : 'Add Question'} />

      <Input
        label="Question"
        placeholder="E.G. How Did You Hear About Us?"
        value={text}
        onChangeText={(t) => {
          setText(t);
          if (errors.text) setErrors({ ...errors, text: undefined });
        }}
        error={errors.text}
      />

      <AppText variant="label" style={styles.label}>
        Question Type
      </AppText>
      <View style={styles.kinds}>
        {KINDS.map((k) => {
          const on = kind === k.kind;
          return (
            <Pressable
              key={k.kind}
              onPress={() => {
                haptic.selection();
                setKind(k.kind);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={k.label.replace('\n', ' ')}
              style={[styles.kind, on && styles.kindOn]}>
              {k.kind === 'single' ? (
                <View style={styles.dotRing}>
                  <View style={[styles.dot, on && styles.dotOn]} />
                </View>
              ) : (
                <Icon name={k.icon} size={20} color={colors.text} />
              )}
              <AppText variant="captionMedium" center style={styles.kindLabel}>
                {k.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      {isSelect ? (
        <>
          <AppText variant="label" style={styles.label}>
            Options (For {kind === 'single' ? 'Single' : 'Multi'} Select)
          </AppText>
          {options.map((opt, i) => (
            <View key={i} style={styles.optionRow}>
              <View style={kind === 'single' ? styles.optCircle : styles.optSquare} />
              <View style={styles.optField}>
                <Input
                  placeholder={`Option ${i + 1}`}
                  value={opt}
                  onChangeText={(t) => {
                    setOptions(options.map((o, j) => (j === i ? t : o)));
                    if (errors.options) setErrors({ ...errors, options: undefined });
                  }}
                  containerStyle={styles.optInput}
                  right={
                    <Pressable
                      onPress={() => setOptions(options.filter((_, j) => j !== i))}
                      disabled={options.length <= 1}
                      hitSlop={8}
                      accessibilityLabel="Remove option">
                      <Icon name="trash-outline" size={18} color={options.length <= 1 ? colors.textMuted : colors.danger} />
                    </Pressable>
                  }
                />
              </View>
            </View>
          ))}
          {errors.options ? (
            <AppText variant="caption" color={colors.danger} style={styles.error}>
              {errors.options}
            </AppText>
          ) : null}
          <Button title="+ Add Option" variant="outlinePrimary" size="md" onPress={() => setOptions([...options, ''])} style={styles.addOption} />
        </>
      ) : null}

      <View style={styles.required}>
        <View style={styles.flex}>
          <AppText variant="bodyMedium">Required</AppText>
          <AppText variant="caption" secondary>
            Make this question mandatory at checkout
          </AppText>
        </View>
        <Toggle value={required} onValueChange={setRequired} />
      </View>
    </Screen>
  );
}

export default QuestionFormScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  label: { marginBottom: 10 },
  kinds: { flexDirection: 'row', gap: 10, marginBottom: 22 },
  kind: {
    flex: 1,
    height: 82,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#333333',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  kindOn: { borderColor: colors.primary },
  kindLabel: { lineHeight: 15 },
  dotRing: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: colors.text },
  dotOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  optCircle: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: '#5A5A5A', marginBottom: 14 },
  optSquare: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: '#5A5A5A', marginBottom: 14 },
  optField: { flex: 1 },
  optInput: { marginBottom: 14 },
  error: { marginTop: -6, marginBottom: 10, marginLeft: 40 },
  addOption: { marginTop: 4, marginBottom: 24 },
  required: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
});

import { Pressable, StyleSheet, View } from 'react-native';

import { formatBytes, pickDocumentAttachment } from '@/components/AttachmentPicker';
import { AppText, Chip, Icon, Input } from '@/components/ui';
import type { Attachment, CheckoutQuestion } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

export type CheckoutAnswer = string | string[] | Attachment | undefined;
export type CheckoutAnswers = Record<string, CheckoutAnswer>;

const isAnswered = (q: CheckoutQuestion, a: CheckoutAnswer) => {
  if (a == null) return false;
  if (typeof a === 'string') return a.trim().length > 0;
  if (Array.isArray(a)) return a.length > 0;
  return !!a.uri;
};

/** Returns `{ questionId: message }` for required questions without an answer. */
export function validateAnswers(questions: CheckoutQuestion[], answers: CheckoutAnswers) {
  const errors: Record<string, string> = {};
  questions.forEach((q) => {
    if (q.required && !isAnswered(q, answers[q.id])) errors[q.id] = q.kind === 'file' ? 'Please upload a file' : 'This question is required';
  });
  return errors;
}

type Props = {
  questions: CheckoutQuestion[];
  answers: CheckoutAnswers;
  errors: Record<string, string>;
  onChange: (questionId: string, answer: CheckoutAnswer) => void;
};

/** Organizer-defined checkout questions (text / single select / multi select chips / file upload). */
export function CheckoutQuestionsForm({ questions, answers, errors, onChange }: Props) {
  return (
    <View>
      {questions.map((q) => {
        const a = answers[q.id];
        const err = errors[q.id];
        const label = (
          <View style={styles.labelRow}>
            <AppText variant="label" style={styles.flexShrink}>
              {q.question}
            </AppText>
            {q.required ? (
              <AppText variant="label" color={colors.primary}>
                {' *'}
              </AppText>
            ) : null}
          </View>
        );

        if (q.kind === 'text') {
          return (
            <View key={q.id}>
              {label}
              <Input placeholder="Your answer" value={typeof a === 'string' ? a : ''} onChangeText={(t) => onChange(q.id, t)} error={err} />
            </View>
          );
        }

        if (q.kind === 'single' || q.kind === 'multi') {
          const selected = q.kind === 'single' ? (typeof a === 'string' ? [a] : []) : Array.isArray(a) ? a : [];
          return (
            <View key={q.id} style={styles.block}>
              {label}
              {q.kind === 'multi' ? (
                <AppText variant="caption" muted style={styles.hint}>
                  Select all that apply
                </AppText>
              ) : null}
              <View style={styles.chips}>
                {q.options.map((opt) => {
                  const on = selected.includes(opt);
                  return (
                    <Chip
                      key={opt}
                      label={opt}
                      size="sm"
                      selected={on}
                      onPress={() => {
                        if (q.kind === 'single') onChange(q.id, on ? undefined : opt);
                        else onChange(q.id, on ? selected.filter((s) => s !== opt) : [...selected, opt]);
                      }}
                    />
                  );
                })}
              </View>
              {err ? (
                <AppText variant="caption" color={colors.danger} style={styles.error}>
                  {err}
                </AppText>
              ) : null}
            </View>
          );
        }

        const file = a && typeof a === 'object' && !Array.isArray(a) ? a : undefined;
        return (
          <View key={q.id} style={styles.block}>
            {label}
            <Pressable
              onPress={async () => {
                haptic.light();
                const picked = await pickDocumentAttachment();
                if (picked) onChange(q.id, picked);
              }}
              style={({ pressed }) => [styles.upload, !!err && styles.uploadError, pressed && styles.pressed]}>
              <Icon name={file ? 'document-attach' : 'attach'} size={20} color={colors.primary} />
              <View style={styles.flex}>
                <AppText variant="bodyMedium" numberOfLines={1}>
                  {file ? (file.name ?? 'Attachment') : 'Upload a file'}
                </AppText>
                <AppText variant="caption" muted>
                  {file ? formatBytes(file.size) || 'Tap to replace' : 'PDF, image or document'}
                </AppText>
              </View>
              {file ? (
                <Pressable onPress={() => onChange(q.id, undefined)} hitSlop={10} accessibilityLabel="Remove file">
                  <Icon name="close-circle" size={20} color={colors.textMuted} />
                </Pressable>
              ) : null}
            </Pressable>
            {err ? (
              <AppText variant="caption" color={colors.danger} style={styles.error}>
                {err}
              </AppText>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  block: { marginBottom: 16 },
  labelRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  hint: { marginTop: -4, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  error: { marginTop: 6, marginLeft: 6 },
  upload: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  uploadError: { borderColor: colors.danger },
  pressed: { opacity: 0.85 },
});

import { Pressable, StyleSheet, View } from 'react-native';

import { formatBytes, pickDocumentAttachment } from '@/components/AttachmentPicker';
import { CheckCircle, IconBox, RadioDot } from '@/components/ticketing';
import { AppText, Icon, Input } from '@/components/ui';
import type { CheckoutQuestion } from '@/data/types';
import { haptic } from '@/lib/haptics';
import type { CheckoutAnswer, CheckoutAnswers } from '@/store';
import { colors, radius } from '@/theme';

export type { CheckoutAnswer, CheckoutAnswers };

const isAnswered = (a: CheckoutAnswer) => {
  if (a == null) return false;
  if (typeof a === 'string') return a.trim().length > 0;
  if (Array.isArray(a)) return a.length > 0;
  return !!a.uri;
};

/** Returns `{ questionId: message }` for required questions without an answer. */
export function validateAnswers(questions: CheckoutQuestion[], answers: CheckoutAnswers) {
  const errors: Record<string, string> = {};
  questions.forEach((q) => {
    if (q.required && !isAnswered(answers[q.id])) errors[q.id] = q.kind === 'file' ? 'Please upload a file' : 'This question is required';
  });
  return errors;
}

/** File-upload answers are capped at 10 MB (Figma: "JPG, PNG or PDF (Max 10 MB)"). */
const MAX_FILE = 10 * 1024 * 1024;

type Props = {
  questions: CheckoutQuestion[];
  answers: CheckoutAnswers;
  errors: Record<string, string>;
  onChange: (questionId: string, answer: CheckoutAnswer) => void;
  onFileError?: (message: string) => void;
};

/**
 * Figma "Additional Information" fields: text → pill input; single select → up to 3 side-by-side radio tiles
 * (more become a radio list); multi select → check list; file → "Choose File" tile.
 */
export function CheckoutQuestionsForm({ questions, answers, errors, onChange, onFileError }: Props) {
  return (
    <View>
      {questions.map((q) => {
        const a = answers[q.id];
        const err = errors[q.id];
        const label = (
          <AppText variant="label" style={styles.label}>
            {q.question}
            {q.kind === 'multi' ? <AppText variant="label" secondary>{' (Select all that apply)'}</AppText> : null}
            {q.required ? <AppText variant="label" color={colors.primary}>{' *'}</AppText> : null}
          </AppText>
        );
        const errorText = err ? (
          <AppText variant="caption" color={colors.danger} style={styles.error}>
            {err}
          </AppText>
        ) : null;

        if (q.kind === 'text') {
          return (
            <View key={q.id}>
              {label}
              <Input placeholder={`Enter your ${q.question.toLowerCase()}`} value={typeof a === 'string' ? a : ''} onChangeText={(t) => onChange(q.id, t)} error={err} />
            </View>
          );
        }

        if (q.kind === 'single') {
          const value = typeof a === 'string' ? a : undefined;
          const tiles = q.options.length <= 3;
          return (
            <View key={q.id} style={styles.block}>
              {label}
              <View style={tiles ? styles.tiles : styles.list}>
                {q.options.map((opt) => {
                  const on = value === opt;
                  return (
                    <Pressable
                      key={opt}
                      onPress={() => {
                        haptic.selection();
                        onChange(q.id, on ? undefined : opt);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                      style={[tiles ? styles.tile : styles.listRow, on && tiles && styles.tileOn]}>
                      <RadioDot on={on} />
                      <AppText variant="h3" style={styles.optText} numberOfLines={1}>
                        {opt}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
              {errorText}
            </View>
          );
        }

        if (q.kind === 'multi') {
          const selected = Array.isArray(a) ? a : [];
          return (
            <View key={q.id} style={styles.block}>
              {label}
              {q.options.map((opt) => {
                const on = selected.includes(opt);
                return (
                  <Pressable
                    key={opt}
                    onPress={() => {
                      haptic.selection();
                      onChange(q.id, on ? selected.filter((s) => s !== opt) : [...selected, opt]);
                    }}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    style={styles.listRow}>
                    {on ? <CheckCircle checked size={22} /> : <View style={styles.emptyCheck} />}
                    <AppText variant="h3" style={styles.optText}>
                      {opt}
                    </AppText>
                  </Pressable>
                );
              })}
              {errorText}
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
                if (!picked) return;
                if (picked.size && picked.size > MAX_FILE) {
                  haptic.error();
                  onFileError?.('That file is larger than 10 MB');
                  return;
                }
                onChange(q.id, picked);
              }}
              style={({ pressed }) => [styles.upload, !!err && styles.uploadError, pressed && styles.pressed]}>
              <IconBox kind="upload" color={colors.text} />
              <View style={styles.flex}>
                <AppText variant="h3" numberOfLines={1} style={styles.optText}>
                  {file ? (file.name ?? 'Attachment') : 'Choose File'}
                </AppText>
                <AppText variant="caption" secondary style={styles.fileHint}>
                  {file ? formatBytes(file.size) || 'Tap to replace' : 'JPG, PNG or PDF (Max 10 MB)'}
                </AppText>
              </View>
              {file ? (
                <Pressable onPress={() => onChange(q.id, undefined)} hitSlop={10} accessibilityLabel="Remove file">
                  <Icon name="close-circle" size={20} color={colors.textMuted} />
                </Pressable>
              ) : null}
            </Pressable>
            {errorText}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  label: { marginBottom: 12 },
  block: { marginBottom: 24 },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, paddingHorizontal: 14, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: 'transparent' },
  tileOn: { borderColor: colors.primary },
  list: { gap: 0 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 7 },
  emptyCheck: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.surfaceHigh },
  optText: { fontSize: 16, lineHeight: 20 },
  error: { marginTop: 6, marginLeft: 6 },
  upload: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 11, borderWidth: 1, borderColor: 'transparent' },
  uploadError: { borderColor: colors.danger },
  fileHint: { marginTop: 4 },
});

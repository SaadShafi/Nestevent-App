import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, BottomSheet, Button, EmptyState, Header, Icon, IconButton, Input, ListRow, Screen, SegmentTabs, Toggle, useToast, type IoniconName } from '@/components/ui';
import type { CheckoutQuestion, CheckoutQuestionKind, CheckoutSettings, CustomFee } from '@/data/types';
import { useEvent } from '@/hooks/useEvent';
import { formatCurrency, uid } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { emptyCheckout, useEventsStore, useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { moveItem } from '../../shared/utils';
import { WizardHeading } from '../../shared/WizardHeading';
import { FormCard } from '../components/FormBits';

export const QUESTION_KINDS: { kind: CheckoutQuestionKind; label: string; icon: IoniconName }[] = [
  { kind: 'text', label: 'Text input', icon: 'text-outline' },
  { kind: 'single', label: 'Single select', icon: 'radio-button-on-outline' },
  { kind: 'multi', label: 'Multi-select', icon: 'checkbox-outline' },
  { kind: 'file', label: 'File upload', icon: 'attach-outline' },
];

export const feeSummary = (f: CustomFee) =>
  f.type === 'percentage' ? `${f.amount}% of order subtotal` : `${formatCurrency(f.amount, { decimals: 2 })} ${f.perTicket ? 'per ticket' : 'per order'}`;

/**
 * Checkout setup — custom fees, checkout questions, confirmation message and event terms of service.
 * Wizard step after Ticket Types (writes draft.checkout); with `eventId` it edits a live event's checkout.
 * `?return=1` (from Review) goes back instead of continuing the wizard.
 */
export function CheckoutSetupScreen({ eventId }: { eventId?: string } = {}) {
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ return?: string }>();
  const event = useEvent(eventId);
  const draftCheckout = useOrganizerStore((s) => s.draft.checkout);
  const setDraft = useOrganizerStore((s) => s.setDraft);
  const upsertEvent = useEventsStore((s) => s.upsertEvent);

  const initial: CheckoutSettings = (eventId ? event?.checkout : draftCheckout) ?? emptyCheckout();
  const [fees, setFees] = useState<CustomFee[]>(initial.customFees);
  const [questions, setQuestions] = useState<CheckoutQuestion[]>(initial.questions);
  const [confirmation, setConfirmation] = useState(initial.confirmationMessage);
  const [terms, setTerms] = useState(initial.termsOfService);

  const [feeEditing, setFeeEditing] = useState<CustomFee | null>(null);
  const [kindMenu, setKindMenu] = useState(false);
  const [questionEditing, setQuestionEditing] = useState<CheckoutQuestion | null>(null);

  if (eventId && !event) {
    return (
      <Screen>
        <Header title="Checkout settings" />
        <EmptyState icon="alert-circle-outline" title="Event not found" message="This event may have been deleted." />
      </Screen>
    );
  }

  const save = () => {
    const checkout: CheckoutSettings = {
      customFees: fees,
      questions,
      confirmationMessage: confirmation.trim(),
      termsOfService: terms.trim(),
    };
    haptic.success();
    if (eventId && event) {
      upsertEvent({ ...event, checkout });
      toast('Checkout settings saved', 'success');
      router.back();
      return;
    }
    setDraft({ checkout });
    if (params.return === '1') router.back();
    else router.push('/organizer/create-event/guest-list');
  };

  const saveFee = (f: CustomFee) => {
    setFees((list) => (list.some((x) => x.id === f.id) ? list.map((x) => (x.id === f.id ? f : x)) : [...list, f]));
    setFeeEditing(null);
  };
  const saveQuestion = (q: CheckoutQuestion) => {
    setQuestions((list) => (list.some((x) => x.id === q.id) ? list.map((x) => (x.id === q.id ? q : x)) : [...list, q]));
    setQuestionEditing(null);
  };

  return (
    <Screen
      scroll
      keyboard
      footer={<Button title={eventId || params.return === '1' ? 'Save' : 'Save & Continue'} variant="white" onPress={save} />}>
      {eventId ? <Header title="Checkout settings" /> : <Header left="back" />}
      {eventId ? null : <WizardHeading title="Checkout Setup" subtitle="Fees, questions and what guests see when they buy." />}

      <FormCard title="Custom fees" subtitle="Add your own fees at checkout">
        {fees.map((f) => (
          <View key={f.id} style={styles.item}>
            <View style={styles.itemIcon}>
              <Icon name="cash-outline" size={18} color={colors.primary} />
            </View>
            <View style={styles.flex}>
              <AppText variant="bodyMedium">{f.name}</AppText>
              <AppText variant="caption" secondary>
                {feeSummary(f)}
              </AppText>
            </View>
            <IconButton name="pencil" size={32} iconSize={14} backgroundColor={colors.surfaceHigh} onPress={() => setFeeEditing(f)} accessibilityLabel={`Edit ${f.name}`} />
            <IconButton
              name="trash-outline"
              size={32}
              iconSize={14}
              color={colors.danger}
              backgroundColor={colors.dangerSoft}
              onPress={() => {
                haptic.light();
                setFees((list) => list.filter((x) => x.id !== f.id));
              }}
              accessibilityLabel={`Remove ${f.name}`}
            />
          </View>
        ))}
        <Button
          title="New custom fee"
          variant="outline"
          size="md"
          left={<Icon name="add" size={18} color={colors.text} />}
          onPress={() => setFeeEditing({ id: uid('fee'), name: '', type: 'fixed', amount: 0, perTicket: true })}
        />
      </FormCard>

      <FormCard title="Checkout questions" subtitle="Ask guests for extra info when they buy (names, sizes, IDs…). Answers are collected with each order.">
        {questions.map((q, i) => {
          const kind = QUESTION_KINDS.find((k) => k.kind === q.kind)!;
          return (
            <View key={q.id} style={styles.item}>
              <View style={styles.itemIcon}>
                <Icon name={kind.icon} size={18} color={colors.primary} />
              </View>
              <Pressable style={styles.flex} onPress={() => setQuestionEditing(q)}>
                <AppText variant="bodyMedium" numberOfLines={2}>
                  {q.question}
                </AppText>
                <AppText variant="caption" secondary>
                  {kind.label}
                  {q.options.length && q.kind !== 'text' && q.kind !== 'file' ? ` · ${q.options.length} options` : ''}
                  {q.required ? ' · Required' : ''}
                </AppText>
              </Pressable>
              <View style={styles.reorder}>
                <Pressable onPress={() => setQuestions(moveItem(questions, i, -1))} disabled={i === 0} hitSlop={6} accessibilityLabel="Move up">
                  <Icon name="chevron-up" size={18} color={i === 0 ? colors.textMuted : colors.text} />
                </Pressable>
                <Pressable onPress={() => setQuestions(moveItem(questions, i, 1))} disabled={i === questions.length - 1} hitSlop={6} accessibilityLabel="Move down">
                  <Icon name="chevron-down" size={18} color={i === questions.length - 1 ? colors.textMuted : colors.text} />
                </Pressable>
              </View>
              <IconButton
                name="trash-outline"
                size={32}
                iconSize={14}
                color={colors.danger}
                backgroundColor={colors.dangerSoft}
                onPress={() => {
                  haptic.light();
                  setQuestions((list) => list.filter((x) => x.id !== q.id));
                }}
                accessibilityLabel="Remove question"
              />
            </View>
          );
        })}
        <Button
          title="Add question"
          variant="outline"
          size="md"
          left={<Icon name="add" size={18} color={colors.text} />}
          onPress={() => setKindMenu(true)}
        />
      </FormCard>

      <FormCard
        title="Confirmation message"
        subtitle="Shown to attendees after checkout, in their receipt email, and in the calendar invite. Leave blank to use the default.">
        <Input placeholder="Your order has been submitted" value={confirmation} onChangeText={setConfirmation} multiline maxLength={500} />
      </FormCard>

      <FormCard
        title="Event terms of service"
        subtitle="If added, attendees will be required to agree to your event's Terms of Service upon checking out">
        <Input placeholder="Enter your event's terms of service…" value={terms} onChangeText={setTerms} multiline maxLength={5000} />
      </FormCard>

      <BottomSheet visible={kindMenu} onClose={() => setKindMenu(false)} title="Add question">
        {QUESTION_KINDS.map((k) => (
          <ListRow
            key={k.kind}
            title={k.label}
            icon={k.icon}
            onPress={() => {
              haptic.light();
              setKindMenu(false);
              setTimeout(
                () => setQuestionEditing({ id: uid('q'), kind: k.kind, question: '', options: k.kind === 'single' || k.kind === 'multi' ? ['', ''] : [], required: false }),
                250,
              );
            }}
          />
        ))}
      </BottomSheet>

      <FeeSheet fee={feeEditing} onClose={() => setFeeEditing(null)} onSave={saveFee} />
      <QuestionSheet question={questionEditing} onClose={() => setQuestionEditing(null)} onSave={saveQuestion} />
    </Screen>
  );
}

export default CheckoutSetupScreen;

/* ─── Custom fee sheet ─────────────────────────────────────────────────────── */

function FeeSheet({ fee, onClose, onSave }: { fee: CustomFee | null; onClose: () => void; onSave: (f: CustomFee) => void }) {
  return (
    <BottomSheet visible={!!fee} onClose={onClose} title={fee?.name ? 'Edit custom fee' : 'New custom fee'} scroll>
      {fee ? <FeeForm key={fee.id} fee={fee} onSave={onSave} /> : null}
    </BottomSheet>
  );
}

function FeeForm({ fee, onSave }: { fee: CustomFee; onSave: (f: CustomFee) => void }) {
  const [name, setName] = useState(fee.name);
  const [type, setType] = useState<CustomFee['type']>(fee.type);
  const [amount, setAmount] = useState(fee.amount ? String(fee.amount) : '');
  const [perTicket, setPerTicket] = useState(fee.perTicket);
  const [errors, setErrors] = useState<{ name?: string; amount?: string }>({});

  const submit = () => {
    const e: typeof errors = {};
    const n = parseFloat(amount);
    if (!name.trim()) e.name = 'Give the fee a name';
    if (!/^\d+(\.\d{1,2})?$/.test(amount.trim()) || !(n > 0)) e.amount = 'Enter an amount greater than 0';
    else if (type === 'percentage' && n > 100) e.amount = 'Percentage can’t exceed 100%';
    setErrors(e);
    if (Object.keys(e).length) {
      haptic.error();
      return;
    }
    haptic.success();
    onSave({ ...fee, name: name.trim(), type, amount: n, perTicket: type === 'fixed' ? perTicket : false });
  };

  return (
    <>
      <Input label="Fee name" placeholder="Venue fee" value={name} onChangeText={setName} error={errors.name} autoCapitalize="words" />
      <AppText variant="label" style={styles.fieldLabel}>
        Fee type
      </AppText>
      <SegmentTabs
        variant="segment"
        items={[
          { key: 'fixed', label: 'Fixed ($)' },
          { key: 'percentage', label: 'Percentage (%)' },
        ]}
        value={type}
        onChange={setType}
        style={styles.segment}
      />
      <Input
        label="Amount"
        placeholder={type === 'fixed' ? '2.50' : '5'}
        value={amount}
        onChangeText={(t) => setAmount(t.replace(/[^0-9.]/g, ''))}
        keyboardType="decimal-pad"
        error={errors.amount}
        left={
          <AppText variant="bodyMedium" secondary>
            {type === 'fixed' ? '$' : '%'}
          </AppText>
        }
      />
      {type === 'fixed' ? (
        <>
          <AppText variant="label" style={styles.fieldLabel}>
            Charged
          </AppText>
          <SegmentTabs
            variant="segment"
            items={[
              { key: 'ticket', label: 'Per ticket' },
              { key: 'order', label: 'Per order' },
            ]}
            value={perTicket ? 'ticket' : 'order'}
            onChange={(k) => setPerTicket(k === 'ticket')}
            style={styles.segment}
          />
        </>
      ) : (
        <AppText variant="caption" muted style={styles.segment}>
          Charged on the order's ticket subtotal (after promo codes).
        </AppText>
      )}
      <Button title="Save fee" variant="white" onPress={submit} />
    </>
  );
}

/* ─── Checkout question sheet ──────────────────────────────────────────────── */

function QuestionSheet({ question, onClose, onSave }: { question: CheckoutQuestion | null; onClose: () => void; onSave: (q: CheckoutQuestion) => void }) {
  const kind = QUESTION_KINDS.find((k) => k.kind === question?.kind);
  return (
    <BottomSheet visible={!!question} onClose={onClose} title={kind?.label ?? 'Question'} scroll>
      {question ? <QuestionForm key={question.id} question={question} onSave={onSave} /> : null}
    </BottomSheet>
  );
}

function QuestionForm({ question, onSave }: { question: CheckoutQuestion; onSave: (q: CheckoutQuestion) => void }) {
  const [text, setText] = useState(question.question);
  const [options, setOptions] = useState<string[]>(question.options);
  const [required, setRequired] = useState(question.required);
  const [errors, setErrors] = useState<{ text?: string; options?: string }>({});
  const isSelect = question.kind === 'single' || question.kind === 'multi';

  const submit = () => {
    const e: typeof errors = {};
    const clean = options.map((o) => o.trim()).filter(Boolean);
    if (!text.trim()) e.text = 'Enter the question';
    if (isSelect && clean.length < 2) e.options = 'Add at least two options';
    else if (isSelect && new Set(clean.map((o) => o.toLowerCase())).size !== clean.length) e.options = 'Options must be unique';
    setErrors(e);
    if (Object.keys(e).length) {
      haptic.error();
      return;
    }
    haptic.success();
    onSave({ ...question, question: text.trim(), options: isSelect ? clean : [], required });
  };

  return (
    <>
      <Input
        label="Question"
        placeholder={question.kind === 'file' ? 'Upload a copy of your ID' : question.kind === 'text' ? "What's your Instagram handle?" : 'T-shirt size'}
        value={text}
        onChangeText={setText}
        error={errors.text}
      />
      {isSelect ? (
        <>
          <AppText variant="label" style={styles.fieldLabel}>
            Options
          </AppText>
          {options.map((opt, i) => (
            <View key={i} style={styles.optionRow}>
              <Icon name={question.kind === 'single' ? 'radio-button-off' : 'square-outline'} size={18} color={colors.textMuted} />
              <Input
                placeholder={`Option ${i + 1}`}
                value={opt}
                onChangeText={(t) => setOptions(options.map((o, j) => (j === i ? t : o)))}
                containerStyle={styles.optionInput}
              />
              <Pressable
                onPress={() => setOptions(options.filter((_, j) => j !== i))}
                disabled={options.length <= 1}
                hitSlop={8}
                accessibilityLabel="Remove option">
                <Icon name="close-circle" size={20} color={options.length <= 1 ? colors.surfaceHigh : colors.textMuted} />
              </Pressable>
            </View>
          ))}
          {errors.options ? (
            <AppText variant="caption" color={colors.danger} style={styles.optionsError}>
              {errors.options}
            </AppText>
          ) : null}
          <Pressable onPress={() => setOptions([...options, ''])} style={styles.addOption} hitSlop={6}>
            <Icon name="add" size={16} color={colors.primary} />
            <AppText variant="label" color={colors.primary}>
              Add option
            </AppText>
          </Pressable>
        </>
      ) : null}
      <View style={styles.requiredRow}>
        <View style={styles.flex}>
          <AppText variant="bodyMedium">Required</AppText>
          <AppText variant="caption" secondary>
            Guests must answer before paying
          </AppText>
        </View>
        <Toggle value={required} onValueChange={setRequired} />
      </View>
      <Button title="Save question" variant="white" onPress={submit} />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 12,
    marginBottom: 10,
  },
  itemIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  reorder: { alignItems: 'center' },
  fieldLabel: { marginBottom: 8 },
  segment: { marginBottom: 16 },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  optionInput: { flex: 1, marginBottom: 10 },
  optionsError: { marginBottom: 8, marginLeft: 6 },
  addOption: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginBottom: 18, marginTop: 2 },
  requiredRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 },
});

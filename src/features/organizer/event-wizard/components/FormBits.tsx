import { type ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { AppText, DateTimeField, Icon, Toggle } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { colors, fonts, radius } from '@/theme';

/** Grouped settings card (Basics / Pricing / Availability…) used by the ticket + checkout setup forms. */
export function FormCard({ title, subtitle, right, children }: { title?: string; subtitle?: string; right?: ReactNode; children: ReactNode }) {
  return (
    <View style={styles.card}>
      {title ? (
        <View style={styles.cardHead}>
          <View style={styles.flex}>
            <AppText variant="h3">{title}</AppText>
            {subtitle ? (
              <AppText variant="caption" secondary style={styles.cardSub}>
                {subtitle}
              </AppText>
            ) : null}
          </View>
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Title + subtitle + switch; expands `children` inline while on (Posh-style option rows). */
export function ToggleRow({
  title,
  subtitle,
  value,
  onChange,
  children,
  last,
}: {
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  children?: ReactNode;
  last?: boolean;
}) {
  return (
    <View style={[styles.toggleWrap, !last && styles.divider]}>
      <Pressable
        onPress={() => {
          haptic.selection();
          onChange(!value);
        }}
        style={styles.toggleRow}
        accessibilityRole="switch"
        accessibilityState={{ checked: value }}>
        <View style={styles.flex}>
          <AppText variant="bodyMedium">{title}</AppText>
          {subtitle ? (
            <AppText variant="caption" secondary style={styles.cardSub}>
              {subtitle}
            </AppText>
          ) : null}
        </View>
        <Toggle
          value={value}
          onValueChange={(v) => {
            haptic.selection();
            onChange(v);
          }}
        />
      </Pressable>
      {value && children ? <View style={styles.expanded}>{children}</View> : null}
    </View>
  );
}

/** Label/value row ("You earn  $35.00"). */
export function ValueRow({ label, hint, value, bold, last }: { label: string; hint?: string; value: string; bold?: boolean; last?: boolean }) {
  return (
    <View style={[styles.valueRow, !last && styles.divider]}>
      <View style={styles.flex}>
        <AppText variant={bold ? 'title' : 'body'} secondary={!bold}>
          {label}
        </AppText>
        {hint ? (
          <AppText variant="caption" muted>
            {hint}
          </AppText>
        ) : null}
      </View>
      <AppText variant={bold ? 'title' : 'bodyMedium'}>{value}</AppText>
    </View>
  );
}

/** "$ [ 35 ] − +" price field with a $1 stepper. */
export function MoneyStepper({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  const num = parseFloat(value) || 0;
  const step = (d: number) => {
    haptic.selection();
    onChange(String(Math.max(0, Math.round((num + d) * 100) / 100)));
  };
  return (
    <View>
      <View style={[styles.money, !!error && styles.moneyError]}>
        <AppText variant="bodyMedium" secondary>
          $
        </AppText>
        <TextInput
          value={value}
          onChangeText={(t) => onChange(t.replace(/[^0-9.]/g, ''))}
          keyboardType="decimal-pad"
          placeholder="0"
          placeholderTextColor={colors.placeholder}
          selectionColor={colors.primary}
          style={styles.moneyInput}
          accessibilityLabel="Ticket price"
        />
        <Pressable onPress={() => step(-1)} hitSlop={6} style={styles.moneyBtn} accessibilityLabel="Decrease price">
          <Icon name="remove" size={18} color={num <= 0 ? colors.textMuted : colors.text} />
        </Pressable>
        <Pressable onPress={() => step(1)} hitSlop={6} style={styles.moneyBtn} accessibilityLabel="Increase price">
          <Icon name="add" size={18} color={colors.text} />
        </Pressable>
      </View>
      {error ? (
        <AppText variant="caption" color={colors.danger} style={styles.error}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

/** Date + time fields editing one Date (sales window / validity). */
export function DateTimePair({
  label,
  value,
  onChange,
  error,
  minimumDate,
}: {
  label: string;
  value: Date | null;
  onChange: (d: Date) => void;
  error?: string;
  minimumDate?: Date;
}) {
  const merge = (part: Date, kind: 'date' | 'time') => {
    const base = value ? new Date(value) : new Date();
    if (kind === 'date') base.setFullYear(part.getFullYear(), part.getMonth(), part.getDate());
    else base.setHours(part.getHours(), part.getMinutes(), 0, 0);
    onChange(base);
  };
  return (
    <View>
      <View style={styles.pair}>
        <DateTimeField label={label} placeholder="Date" mode="date" value={value} onChange={(d) => merge(d, 'date')} minimumDate={minimumDate} containerStyle={styles.flex} />
        <DateTimeField label=" " placeholder="Time" mode="time" value={value} onChange={(d) => merge(d, 'time')} containerStyle={styles.flex} />
      </View>
      {error ? (
        <AppText variant="caption" color={colors.danger} style={styles.pairError}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    backgroundColor: colors.bgElevated,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 16,
    marginBottom: 16,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  cardSub: { marginTop: 2 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  toggleWrap: { paddingVertical: 4 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  expanded: { paddingTop: 6, paddingBottom: 4 },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  money: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingLeft: 18,
    paddingRight: 6,
    height: 52,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  moneyError: { borderColor: colors.danger },
  moneyInput: { flex: 1, color: colors.text, fontFamily: fonts.medium, fontSize: 17, height: '100%', paddingVertical: 0 },
  moneyBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  error: { marginTop: 6, marginLeft: 6 },
  pair: { flexDirection: 'row', gap: 12 },
  pairError: { marginTop: -10, marginBottom: 12, marginLeft: 6 },
});

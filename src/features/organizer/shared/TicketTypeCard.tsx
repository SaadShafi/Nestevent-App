import { type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Icon, IconButton, Toggle, type IoniconName } from '@/components/ui';
import type { TicketType } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

import { ticketStatusChips, ticketSummary } from './utils';

type Props = {
  ticket: TicketType;
  selected?: boolean;
  onPress?: () => void;
  /** Circular pencil + red trash on the right (Ticket Types hub) */
  onEdit?: () => void;
  onRemove?: () => void;
  /** Duplicate / reorder actions (Ticket Types hub) — render a toolbar under the card body. */
  onDuplicate?: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  /** Toggle for the guest-list row */
  onToggle?: (v: boolean) => void;
  /** Inline "Edit" pencil link next to the name (Review Event) */
  editLink?: () => void;
  right?: ReactNode;
  showQty?: boolean;
  /** Sold / total line + status chips (Hidden, Sold out, Password…). */
  showStatus?: boolean;
};

const TONE: Record<ReturnType<typeof ticketStatusChips>[number]['tone'], { bg: string; fg: string }> = {
  muted: { bg: colors.surfaceHigh, fg: colors.textSecondary },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  warning: { bg: 'rgba(245,158,11,0.16)', fg: colors.warning },
  info: { bg: 'rgba(59,130,246,0.16)', fg: colors.info },
  success: { bg: colors.successSoft, fg: colors.success },
};

function ToolButton({ icon, label, onPress, disabled, danger }: { icon: IoniconName; label: string; onPress?: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <IconButton
      name={icon}
      size={32}
      iconSize={15}
      color={disabled ? colors.textMuted : danger ? colors.danger : colors.text}
      backgroundColor={danger ? colors.dangerSoft : colors.surfaceHigh}
      onPress={disabled ? undefined : onPress}
      accessibilityLabel={label}
    />
  );
}

/** Ticket type card used by the wizard hub, Review Event and the Choose Ticket Type sheet. */
export function TicketTypeCard({
  ticket,
  selected,
  onPress,
  onEdit,
  onRemove,
  onDuplicate,
  onMoveUp,
  onMoveDown,
  onToggle,
  editLink,
  right,
  showQty = true,
  showStatus = true,
}: Props) {
  const guest = !!ticket.isGuestList;
  const toolbar = !!onDuplicate;
  const chips = showStatus ? ticketStatusChips(ticket) : [];
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [styles.card, selected && styles.selected, pressed && onPress && styles.pressed]}>
      <View style={styles.row}>
        {guest ? (
          <View style={styles.guestIcon}>
            <Icon name="people" size={22} color={colors.primary} />
          </View>
        ) : null}
        <View style={styles.flex}>
          <View style={styles.nameRow}>
            <AppText variant="h2" style={styles.name}>
              {ticket.name}
            </AppText>
            {editLink ? (
              <Pressable onPress={editLink} hitSlop={8} style={styles.editLink}>
                <Icon name="pencil" size={12} color={colors.text} />
                <AppText variant="captionMedium">Edit</AppText>
              </Pressable>
            ) : null}
          </View>
          <AppText variant="caption" secondary style={styles.summary}>
            {ticketSummary(ticket, { qty: showQty && !showStatus })}
          </AppText>
          {showStatus ? (
            <AppText variant="caption" muted style={styles.summary}>
              {ticket.sold.toLocaleString('en-US')} / {ticket.quantity.toLocaleString('en-US')} sold
            </AppText>
          ) : null}
        </View>
        {!toolbar && (onEdit || onRemove) ? (
          <View style={styles.actionsCol}>
            <View style={styles.actions}>
              {onEdit ? <IconButton name="pencil" size={30} iconSize={14} backgroundColor={colors.surfaceHigh} onPress={onEdit} accessibilityLabel="Edit ticket type" /> : null}
              {onRemove ? (
                <IconButton name="trash-outline" size={30} iconSize={14} color={colors.danger} backgroundColor={colors.dangerSoft} onPress={onRemove} accessibilityLabel="Remove ticket type" />
              ) : null}
            </View>
            {onToggle ? <GuestToggle ticket={ticket} onToggle={onToggle} /> : null}
          </View>
        ) : null}
        {toolbar && onToggle ? <GuestToggle ticket={ticket} onToggle={onToggle} /> : null}
        {right}
      </View>

      {chips.length ? (
        <View style={styles.chips}>
          {chips.map((c) => (
            <View key={c.label} style={[styles.chip, { backgroundColor: TONE[c.tone].bg }]}>
              <AppText variant="captionMedium" color={TONE[c.tone].fg}>
                {c.label}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}

      {toolbar ? (
        <View style={styles.toolbar}>
          <ToolButton icon="arrow-up" label="Move up" onPress={onMoveUp} disabled={!onMoveUp} />
          <ToolButton icon="arrow-down" label="Move down" onPress={onMoveDown} disabled={!onMoveDown} />
          <View style={styles.flex} />
          {onDuplicate ? <ToolButton icon="copy-outline" label="Duplicate ticket type" onPress={onDuplicate} /> : null}
          {onEdit ? <ToolButton icon="pencil" label="Edit ticket type" onPress={onEdit} /> : null}
          {onRemove ? <ToolButton icon="trash-outline" label="Remove ticket type" onPress={onRemove} danger /> : null}
        </View>
      ) : null}
    </Pressable>
  );
}

function GuestToggle({ ticket, onToggle }: { ticket: TicketType; onToggle: (v: boolean) => void }) {
  return (
    <Toggle
      value={ticket.enabled}
      onValueChange={(v) => {
        haptic.selection();
        onToggle(v);
      }}
    />
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 18,
    borderWidth: 1.5,
    borderColor: 'transparent',
    marginBottom: 14,
  },
  selected: { borderColor: colors.primary },
  pressed: { opacity: 0.9 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flexShrink: 1 },
  editLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  summary: { marginTop: 4 },
  guestIcon: { width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,107,0,0.16)', alignItems: 'center', justifyContent: 'center' },
  actionsCol: { alignItems: 'flex-end', gap: 10 },
  actions: { flexDirection: 'row', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  chip: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});

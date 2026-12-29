import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AppText, Icon, type IoniconName } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

/** Figma check green (Ticket Types hub / Manage Group / Confirmation preview). */
export const CHECK_GREEN = '#6DB33F';

/* ─── Icon box ─────────────────────────────────────────────────────────────── */

export type TicketIconKind = 'crown' | 'ticket' | 'fee' | 'door' | 'validity' | 'unlock' | 'upload';

const MCI: Record<TicketIconKind, keyof typeof MaterialCommunityIcons.glyphMap> = {
  crown: 'crown-outline',
  ticket: 'ticket-confirmation',
  fee: 'tag-text',
  door: 'storefront',
  validity: 'calendar-clock',
  unlock: 'lock-open-variant-outline',
  upload: 'tray-arrow-up',
};

/** 48pt rounded square with an orange glyph (group / fee / setting rows). */
export function IconBox({ kind, size = 48, color = colors.primary }: { kind: TicketIconKind; size?: number; color?: string }) {
  return (
    <View style={[styles.iconBox, { width: size, height: size, borderRadius: size * 0.3 }]}>
      <MaterialCommunityIcons name={MCI[kind]} size={Math.round(size * 0.55)} color={color} />
    </View>
  );
}

/* ─── Check circle / radio dot ─────────────────────────────────────────────── */

/** Filled check (orange in Cart, green in the organizer hub) or an empty ring. */
export function CheckCircle({ checked, color = colors.primary, size = 25 }: { checked: boolean; color?: string; size?: number }) {
  return checked ? (
    <View style={[styles.check, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }]}>
      <Icon name="checkmark" size={size * 0.64} color={colors.black} />
    </View>
  ) : (
    <View style={[styles.check, styles.checkOff, { width: size, height: size, borderRadius: size / 2 }]} />
  );
}

/** Radio indicator: orange dot inside a dark ring when on, a grey ring when off. */
export function RadioDot({ on }: { on: boolean }) {
  return <View style={[styles.radio, on && styles.radioOn]}>{on ? <View style={styles.radioInner} /> : null}</View>;
}

/* ─── Radio tile ───────────────────────────────────────────────────────────── */

type TileProps = {
  label: string;
  caption?: string;
  selected: boolean;
  onPress: () => void;
  left?: ReactNode;
  /** Radio dot on the right (default) or none (Question Type grid). */
  radio?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Selected label turns orange (Calculation Type / Group Visibility). */
  tintLabel?: boolean;
};

/** Selectable pill tile — Calculation Type, Group Visibility, Apply To, Condition, Payment Method. */
export function RadioTile({ label, caption, selected, onPress, left, radio = true, style, tintLabel = true }: TileProps) {
  return (
    <Pressable
      onPress={() => {
        haptic.selection();
        onPress();
      }}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.tile, caption ? styles.tileTall : null, selected && styles.tileOn, pressed && styles.pressed, style]}>
      {left}
      <View style={styles.flex}>
        <AppText variant={caption ? 'title' : 'bodyMedium'} color={selected && tintLabel && !caption ? colors.primary : colors.text} numberOfLines={1}>
          {label}
        </AppText>
        {caption ? (
          <AppText variant="caption" secondary>
            {caption}
          </AppText>
        ) : null}
      </View>
      {radio ? <RadioDot on={selected} /> : null}
    </Pressable>
  );
}

/* ─── Info note ────────────────────────────────────────────────────────────── */

/** Surface card with a leading icon and copy (Rule Summary / Rule Preview / group visibility hint). */
export function InfoNote({ icon = 'checkmark-circle', iconColor = colors.white, children, style }: { icon?: IoniconName; iconColor?: string; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.note, style]}>
      <Icon name={icon} size={20} color={iconColor} />
      <AppText style={styles.noteText}>{children}</AppText>
    </View>
  );
}

/* ─── Status pill ──────────────────────────────────────────────────────────── */

export function StatusPill({ label, tone = 'muted' }: { label: string; tone?: 'muted' | 'primary' }) {
  return (
    <View style={[styles.pill, tone === 'primary' ? styles.pillPrimary : styles.pillMuted]}>
      <AppText variant="captionMedium" color={tone === 'primary' ? colors.black : colors.text}>
        {label}
      </AppText>
    </View>
  );
}

/* ─── Collapsible ticket section ───────────────────────────────────────────── */

type SectionProps = {
  icon: TicketIconKind;
  title: string;
  meta: string;
  /** Next to the title (pencil / trash in the organizer hub). */
  titleRight?: ReactNode;
  defaultOpen?: boolean;
  /** Controlled open state. */
  open?: boolean;
  onToggle?: (open: boolean) => void;
  children?: ReactNode;
  selected?: boolean;
};

/** "VIP Experience · $299 · 3 Tickets ⌃" card that expands to its tickets (Ticket Types / Cart / Sell Ticket). */
export function TicketSectionCard({ icon, title, meta, titleRight, defaultOpen = false, open, onToggle, children, selected }: SectionProps) {
  const [inner, setInner] = useState(defaultOpen);
  const isOpen = open ?? inner;
  const toggle = () => {
    haptic.selection();
    if (open === undefined) setInner(!isOpen);
    onToggle?.(!isOpen);
  };
  return (
    <View style={[styles.section, selected && styles.sectionSelected]}>
      <Pressable onPress={toggle} style={({ pressed }) => [styles.sectionHead, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}>
        <IconBox kind={icon} />
        <View style={styles.flex}>
          <View style={styles.titleRow}>
            <AppText variant="h2" numberOfLines={1} style={styles.shrink}>
              {title}
            </AppText>
            {titleRight}
          </View>
          <AppText variant="caption" secondary style={styles.meta}>
            {meta}
          </AppText>
        </View>
        <View style={styles.chevron}>
          <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.text} />
        </View>
      </Pressable>
      {isOpen && children ? <View style={styles.sectionBody}>{children}</View> : null}
    </View>
  );
}

/** One ticket inside a section: check + name + price, then a hairline divider. */
export function SectionTicketRow({
  name,
  price,
  left,
  right,
  onPress,
  last,
  dim,
}: {
  name: string;
  price: string;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  last?: boolean;
  dim?: boolean;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[styles.ticketRow, !last && styles.divider]}>
      {left}
      <View style={[styles.flex, dim && styles.dim]}>
        <AppText variant="h3" style={styles.ticketName} numberOfLines={1}>
          {name}
        </AppText>
        <AppText variant="caption" secondary>
          {price}
        </AppText>
      </View>
      {right}
    </Pressable>
  );
}

/* ─── Selectable section (Cart / Sell Ticket) ──────────────────────────────── */

export type PickRow = {
  tt: { id: string; name: string; price: number };
  /** Can be checked right now. */
  selectable: boolean;
  /** Replaces the check (Sold out pill, Unlock button…). */
  status?: ReactNode;
  /** Extra line under the price (Available after…, Requires approval…). */
  note?: ReactNode;
  /** Tapping the check of a non-selectable row (e.g. password unlock). */
  onBlockedPress?: () => void;
};

type SelectableSectionProps = {
  icon: TicketIconKind;
  title: string;
  meta: string;
  rows: PickRow[];
  selectedIds: string[];
  qty: number;
  maxQty: number;
  minQty?: number;
  onToggleTicket: (ttId: string) => void;
  onQty: (n: number) => void;
  open: boolean;
  onToggleOpen: (open: boolean) => void;
  stepper: (props: { value: number; min: number; max: number; onChange: (v: number) => void }) => ReactNode;
};

/** Group card whose tickets are picked with checks and share one "Tickets Quantity" stepper (Figma Cart). */
export function SelectableSection({ icon, title, meta, rows, selectedIds, qty, maxQty, minQty = 1, onToggleTicket, onQty, open, onToggleOpen, stepper }: SelectableSectionProps) {
  return (
    <TicketSectionCard icon={icon} title={title} meta={meta} open={open} onToggle={onToggleOpen} selected={selectedIds.length > 0}>
      {rows.map((r) => {
        const checked = selectedIds.includes(r.tt.id);
        return (
          <SectionTicketRow
            key={r.tt.id}
            name={r.tt.name}
            price={r.tt.price > 0 ? `$${r.tt.price.toFixed(2)}` : 'Free'}
            dim={!r.selectable && !checked}
            onPress={r.selectable || checked ? () => onToggleTicket(r.tt.id) : r.onBlockedPress}
            left={r.status ? undefined : <CheckCircle checked={checked} />}
            right={
              r.status || r.note ? (
                <View style={styles.rowRight}>
                  {r.status}
                  {r.note}
                </View>
              ) : undefined
            }
          />
        );
      })}
      <View style={styles.qtyRow}>
        <AppText variant="h3" style={styles.flex}>
          Tickets Quantity
        </AppText>
        {stepper({ value: qty, min: minQty, max: Math.max(minQty, maxQty), onChange: onQty })}
      </View>
    </TicketSectionCard>
  );
}

const styles = StyleSheet.create({
  rowRight: { alignItems: 'flex-end', gap: 6, maxWidth: 160 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', paddingTop: 16, paddingBottom: 4 },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  dim: { opacity: 0.55 },
  pressed: { opacity: 0.85 },
  iconBox: { backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  check: { alignItems: 'center', justifyContent: 'center' },
  checkOff: { borderWidth: 1.5, borderColor: '#BDBDBD' },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: '#4A4A4A', alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: '#3A2A20', backgroundColor: '#3A2A20' },
  radioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: 55,
    paddingHorizontal: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  tileTall: { height: 60 },
  tileOn: { borderColor: colors.primary },
  note: { flexDirection: 'row', gap: 10, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 15 },
  noteText: { flex: 1, fontSize: 16, lineHeight: 22 },
  pill: { borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 7 },
  pillMuted: { backgroundColor: colors.surfaceHigh, borderWidth: 1, borderColor: '#4A4A4A' },
  pillPrimary: { backgroundColor: colors.primary },
  section: { backgroundColor: colors.surface, borderRadius: radius.xl, marginBottom: 16, borderWidth: 1.5, borderColor: 'transparent' },
  sectionSelected: { borderColor: colors.primary },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 10, paddingRight: 20 },
  /** Fixed box: the up/down chevron sits vertically centred, on the same right edge as the body (20pt). */
  chevron: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  meta: { marginTop: 4 },
  sectionBody: { paddingHorizontal: 20, paddingBottom: 14 },
  ticketRow: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 18 },
  ticketName: { fontSize: 18, lineHeight: 22 },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#3A3A3A' },
});

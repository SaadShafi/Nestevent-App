import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { formatCurrency } from '@/lib/format';
import type { FeeLine } from '@/store';
import { colors } from '@/theme';

type Totals = {
  quantity: number;
  subtotal: number;
  tax: number;
  total: number;
  discountAmt?: number;
  serviceFee?: number;
  customFees?: FeeLine[];
};

function Row({ label, value, bold, pending }: { label: string; value: string; bold?: boolean; pending?: boolean }) {
  return (
    <View style={styles.row}>
      <AppText variant={bold ? 'h2' : 'caption'} secondary={!bold} style={styles.label} numberOfLines={1}>
        {label}
      </AppText>
      {pending ? (
        bold ? (
          <ActivityIndicator size="small" color={colors.primary} accessibilityLabel="Calculating total" />
        ) : (
          <View style={styles.skeleton} />
        )
      ) : (
        <AppText variant={bold ? 'h2' : 'caption'} secondary={!bold}>
          {value}
        </AppText>
      )}
    </View>
  );
}

const money = (n: number) => formatCurrency(n, { decimals: 2 });

/**
 * Quantity / Tax fee / Ticket Price / Total Payment rows (Cart, Figma labels).
 * `pending`: the server quote for the current selection hasn't arrived yet — amounts show a placeholder instead of
 * a provisional number that would then jump (or a $0.00 that looks like a free ticket).
 */
export function OrderSummaryRows({ totals, promoCode, pending }: { totals: Totals; promoCode?: string | null; pending?: boolean }) {
  // Figma Cart shows four rows; every fee is folded into one line (Checkout itemises them).
  const fees = totals.tax + (totals.serviceFee ?? 0) + (totals.customFees ?? []).reduce((n, f) => n + f.amount, 0);
  return (
    <View style={styles.rows}>
      <Row label="Quantity" value={`${totals.quantity}`} />
      <Row label="Tax fee" value={money(fees)} pending={pending} />
      <Row label="Ticket Price" value={money(totals.subtotal)} pending={pending} />
      {!pending && promoCode && totals.discountAmt ? (
        <View style={styles.row}>
          <AppText variant="caption" color={colors.success}>
            Promo {promoCode}
          </AppText>
          <AppText variant="caption" color={colors.success}>
            -{money(totals.discountAmt)}
          </AppText>
        </View>
      ) : null}
      <Row label="Total Payment" value={money(totals.total)} bold pending={pending} />
    </View>
  );
}

const styles = StyleSheet.create({
  rows: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 18 },
  label: { flexShrink: 1 },
  skeleton: { width: 56, height: 10, borderRadius: 5, backgroundColor: colors.surfaceHigh },
});

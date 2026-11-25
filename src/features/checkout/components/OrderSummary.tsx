import { StyleSheet, View } from 'react-native';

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

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.row}>
      <AppText variant={bold ? 'h2' : 'caption'} secondary={!bold} style={styles.label} numberOfLines={1}>
        {label}
      </AppText>
      <AppText variant={bold ? 'h2' : 'caption'} secondary={!bold}>
        {value}
      </AppText>
    </View>
  );
}

const money = (n: number) => formatCurrency(n, { decimals: 2 });

/** Quantity / Tax fee / Ticket Price / Total Payment rows (Cart, Figma labels). */
export function OrderSummaryRows({ totals, promoCode }: { totals: Totals; promoCode?: string | null }) {
  // Figma Cart shows four rows; every fee is folded into one line (Checkout itemises them).
  const fees = totals.tax + (totals.serviceFee ?? 0) + (totals.customFees ?? []).reduce((n, f) => n + f.amount, 0);
  return (
    <View style={styles.rows}>
      <Row label="Quantity" value={`${totals.quantity}`} />
      <Row label="Tax fee" value={money(fees)} />
      <Row label="Ticket Price" value={formatCurrency(totals.subtotal)} />
      {promoCode && totals.discountAmt ? (
        <View style={styles.row}>
          <AppText variant="caption" color={colors.success}>
            Promo {promoCode}
          </AppText>
          <AppText variant="caption" color={colors.success}>
            -{money(totals.discountAmt)}
          </AppText>
        </View>
      ) : null}
      <Row label="Total Payment" value={formatCurrency(totals.total)} bold />
    </View>
  );
}

const styles = StyleSheet.create({
  rows: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { flexShrink: 1 },
});

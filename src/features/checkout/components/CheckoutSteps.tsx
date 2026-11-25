import { Fragment, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, Icon } from '@/components/ui';
import { colors } from '@/theme';

const STEPS = ['Tickets', 'Information', 'Payment', 'Confirmation'] as const;
const DOT = 34;
const LABEL_W = 80;

/** Figma checkout progress: 1 Tickets · 2 Information · 3 Payment · 4 Confirmation. `current` is 1-based. */
export function CheckoutSteps({ current }: { current: 1 | 2 | 3 | 4 }) {
  const [width, setWidth] = useState(0);
  // Dot centres sit at DOT/2 + k·(width − DOT)/3; each label is centred under its dot, clamped to the edges.
  const centre = (k: number) => DOT / 2 + (k * (width - DOT)) / (STEPS.length - 1);
  return (
    <View
      style={styles.wrap}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${current} of 4: ${STEPS[current - 1]}`}>
      <View style={styles.track}>
        {STEPS.map((label, i) => {
          const n = i + 1;
          const done = n < current;
          const active = n === current;
          return (
            <Fragment key={label}>
              {i > 0 ? <View style={[styles.line, n <= current && styles.lineOn]} /> : null}
              <View style={[styles.dot, (done || active) && styles.dotOn]}>
                {done ? (
                  <Icon name="checkmark" size={18} color={colors.black} />
                ) : (
                  <AppText variant="captionMedium" color={colors.white}>
                    {n}
                  </AppText>
                )}
              </View>
            </Fragment>
          );
        })}
      </View>
      <View style={styles.labels}>
        {width > 0
          ? STEPS.map((label, i) => (
              <AppText
                key={label}
                variant="caption"
                center
                color={i + 1 === current ? colors.primary : colors.text}
                style={[styles.label, { left: Math.min(Math.max(centre(i) - LABEL_W / 2, -6), width - LABEL_W + 6) }]}>
                {label}
              </AppText>
            ))
          : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 4, marginBottom: 18 },
  track: { flexDirection: 'row', alignItems: 'center' },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: '#2E2E2E', alignItems: 'center', justifyContent: 'center' },
  dotOn: { backgroundColor: colors.primary },
  line: { flex: 1, height: 3, backgroundColor: '#2E2E2E' },
  lineOn: { backgroundColor: colors.primary },
  labels: { height: 18, marginTop: 8 },
  label: { position: 'absolute', top: 0, width: LABEL_W },
});

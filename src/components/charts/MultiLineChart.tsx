import { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';

import { AppText } from '@/components/ui';
import { colors } from '@/theme';

import { smoothPath } from './LineChart';

export type LineSeries = { values: number[]; color: string; dashed?: boolean };

type Props = {
  /** Every series must have one value per label; all share the same y scale. */
  series: LineSeries[];
  labels: string[];
  height?: number;
  /** Number of horizontal gridlines / y-axis ticks (incl. 0). */
  ticks?: number;
  formatY?: (v: number) => string;
};

const AXIS_W = 34;

function niceMax(v: number) {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return step * pow;
}

const compact = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : `${Math.round(v)}`);

/** Several smooth lines on one gridded y axis (Link Performance "Clicks & Sales"). */
export function MultiLineChart({ series, labels, height = 180, ticks = 6, formatY = compact }: Props) {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const padY = 8;
  const innerW = Math.max(0, width - AXIS_W - 8);
  const innerH = height - padY * 2;
  const count = Math.max(1, ...series.map((s) => s.values.length));
  const step = count > 1 ? innerW / (count - 1) : 0;
  const y = (v: number) => padY + innerH - (v / max) * innerH;
  const tickValues = Array.from({ length: ticks }, (_, i) => (max / (ticks - 1)) * (ticks - 1 - i));

  return (
    <View onLayout={onLayout} style={styles.wrap}>
      <View style={styles.row}>
        <View style={[styles.axis, { height }]}>
          {tickValues.map((v) => (
            <AppText key={v} variant="caption" muted style={[styles.tick, { top: y(v) - 8 }]}>
              {formatY(v)}
            </AppText>
          ))}
        </View>
        {width > 0 ? (
          <Svg width={width - AXIS_W} height={height}>
            {tickValues.map((v) => (
              <Line key={v} x1={0} x2={innerW + 8} y1={y(v)} y2={y(v)} stroke={colors.border} strokeWidth={1} />
            ))}
            {series.map((s, i) => (
              <Path
                key={i}
                d={smoothPath(s.values.map((v, j) => ({ x: 4 + j * step, y: y(v) })))}
                stroke={s.color}
                strokeWidth={2}
                strokeDasharray={s.dashed ? '5 4' : undefined}
                fill="none"
              />
            ))}
          </Svg>
        ) : (
          <View style={{ height }} />
        )}
      </View>
      <View style={[styles.labels, { marginLeft: AXIS_W }]}>
        {labels.map((l, i) => (
          <AppText key={`${l}-${i}`} variant="caption" muted>
            {l}
          </AppText>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%' },
  row: { flexDirection: 'row' },
  axis: { width: AXIS_W },
  tick: { position: 'absolute', right: 6 },
  labels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
});

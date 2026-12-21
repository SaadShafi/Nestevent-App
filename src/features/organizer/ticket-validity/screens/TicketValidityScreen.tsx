import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { IconBox } from '@/components/ticketing';
import { AppText, Button, EmptyState, Header, Icon, Screen, Toggle } from '@/components/ui';
import { useEvent } from '@/hooks/useEvent';
import { haptic } from '@/lib/haptics';
import { ticketValidity, validityLabel } from '@/lib/ticketing';
import { useEventsStore } from '@/store';
import { colors, radius } from '@/theme';

import { MissingEvent } from '../../checkout-setup/screens/CustomFeesScreen';
import { useValiditySync } from '../useValiditySync';

/** Figma "Ticket Validity" — master switch + one validity rule per ticket type. */
export function TicketValidityScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const upsertEvent = useEventsStore((s) => s.upsertEvent);
  const { loading, push } = useValiditySync(id);

  if (!event && loading) return null;
  if (!event) return <MissingEvent title="Ticket Validity" />;

  const ruled = event.ticketTypes.filter((t) => ticketValidity(t));
  const enabled = !!event.validityEnabled;
  const open = (ticket?: string) => router.push({ pathname: '/organizer/event/[id]/validity-rule', params: ticket ? { id: event.id, ticket } : { id: event.id } });

  return (
    <Screen scroll>
      <Header title="Ticket Validity" />
      <AppText variant="caption" secondary center style={styles.intro}>
        Set when tickets are valid and when they expire.
      </AppText>

      <View style={styles.enable}>
        <IconBox kind="validity" />
        <AppText variant="h3" style={[styles.flex, styles.enableTitle]}>
          Enable Ticket Validity
        </AppText>
        <Toggle
          value={enabled}
          onValueChange={(v) => {
            haptic.selection();
            upsertEvent({ ...event, validityEnabled: v });
            void push();
          }}
        />
      </View>

      <AppText variant="label" style={styles.label}>
        Validity Rules
      </AppText>
      {ruled.length === 0 ? <EmptyState icon="time-outline" title="No validity rules" message="Tickets stay valid for the whole event until you add a rule." /> : null}
      {ruled.map((t) => (
        <Pressable key={t.id} onPress={() => open(t.id)} style={({ pressed }) => [styles.row, !enabled && styles.off, pressed && styles.pressed]}>
          <View style={styles.rowIcon}>
            <Icon name="calendar" size={22} color={colors.primary} />
          </View>
          <View style={styles.flex}>
            <AppText variant="bodyMedium">{t.name}</AppText>
            <AppText variant="caption" secondary style={styles.rowSub}>
              {validityLabel(ticketValidity(t)!)}
            </AppText>
          </View>
          <Icon name="chevron-forward" size={20} color={colors.text} />
        </Pressable>
      ))}

      <Button title="+ Add Validity Rule" variant="white" onPress={() => open()} style={styles.add} disabled={ruled.length >= event.ticketTypes.length} />
    </Screen>
  );
}

export default TicketValidityScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  off: { opacity: 0.5 },
  intro: { fontSize: 14, lineHeight: 20, marginHorizontal: 40, marginTop: -4 },
  enable: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: colors.surface, borderRadius: radius.xl, padding: 17, marginTop: 22 },
  enableTitle: { fontSize: 18 },
  label: { marginTop: 22, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surface, borderRadius: radius.xl, padding: 15, marginBottom: 16 },
  rowIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  rowSub: { marginTop: 4, fontSize: 14, lineHeight: 17 },
  add: { marginTop: 6 },
});

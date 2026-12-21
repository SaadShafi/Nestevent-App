import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { InfoNote } from '@/components/ticketing';
import { AppText, Button, EmptyState, Header, Screen, Toggle } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { isRuleActive, ruleSentence, ruleSummary } from '@/lib/ticketing';
import { colors, radius } from '@/theme';

import { MissingEvent } from '../../checkout-setup/screens/CustomFeesScreen';
import { editorParams, useSetupStep } from '../../shared/useEventSetup';
import { useEventSetup } from '../../event-wizard/useRemoteSetup';

/**
 * Figma "Ticket Rules" — conditional purchase rules ("Tier 3 available after Door Price sells out").
 * A rule is the `options.link` of the ticket type it controls.
 */
export function TicketRulesScreen({ eventId }: { eventId?: string } = {}) {
  const router = useRouter();
  const { ticketTypes, patch, missing } = useEventSetup(eventId);
  const { wizard, footerLabel, finish } = useSetupStep('ticket-rules', eventId);

  if (missing) return <MissingEvent title="Conditional Purchase Rules" />;

  const ruled = ticketTypes.filter((t) => t.options?.link);
  const active = ruled.filter((t) => isRuleActive(t.options?.link));
  const nameOf = (id: string) => ticketTypes.find((t) => t.id === id);
  const openForm = (id?: string) => router.push({ pathname: '/organizer/create-event/ticket-rule', params: editorParams(eventId, { id }) });

  const setActive = (ttId: string, on: boolean) => {
    haptic.selection();
    patch({
      ticketTypes: ticketTypes.map((t) => (t.id === ttId && t.options?.link ? { ...t, options: { ...t.options, link: { ...t.options.link, active: on } } } : t)),
    });
  };

  return (
    <Screen scroll footer={wizard ? <Button title={footerLabel} variant="white" onPress={finish} /> : undefined}>
      <Header title="Ticket Rules" />
      <AppText variant="label" center secondary style={styles.kicker}>
        Conditional Purchase Rules
      </AppText>

      <AppText variant="h1" style={styles.heading}>
        Conditional Ticket Rules
      </AppText>
      <AppText variant="caption" secondary style={styles.intro}>
        Set rules to make a ticket available based on another ticket's sales status.
      </AppText>
      <Button
        title="+ Add Rule"
        variant="white"
        onPress={() => {
          if (ticketTypes.length < 2) {
            haptic.error();
            return;
          }
          openForm();
        }}
        disabled={ticketTypes.length < 2}
        style={styles.add}
      />

      {ruled.length === 0 ? (
        <EmptyState
          icon="git-branch-outline"
          title="No rules yet"
          message={ticketTypes.length < 2 ? 'Add at least two ticket types to create a rule.' : 'E.g. unlock Tier 3 once Door Price sells out.'}
        />
      ) : (
        <>
          <AppText variant="label" style={styles.section}>
            Active Rules ({active.length})
          </AppText>
          {ruled.map((t) => {
            const link = t.options!.link!;
            return (
              <Pressable key={t.id} onPress={() => openForm(t.id)} style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
                <View style={styles.flex}>
                  <AppText variant="h3" style={styles.name} numberOfLines={1}>
                    {t.name}
                  </AppText>
                  <AppText variant="caption" secondary style={styles.sentence}>
                    {ruleSentence(link, nameOf(link.ticketTypeId))}
                  </AppText>
                </View>
                <Toggle value={isRuleActive(link)} onValueChange={(v) => setActive(t.id, v)} />
              </Pressable>
            );
          })}

          {active.length ? (
            <>
              <AppText variant="label" style={styles.section}>
                Rule Summary
              </AppText>
              {active.map((t) => (
                <InfoNote key={t.id} style={styles.note}>
                  {ruleSummary(t, t.options!.link!, nameOf(t.options!.link!.ticketTypeId), { automatically: true })}
                </InfoNote>
              ))}
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

export default TicketRulesScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  kicker: { marginTop: -6 },
  heading: { fontSize: 22, lineHeight: 27, marginTop: 18 },
  intro: { marginTop: 10, fontSize: 14, lineHeight: 17 },
  add: { marginTop: 26, marginBottom: 26 },
  section: { fontSize: 15, marginBottom: 16 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 15, marginBottom: 14 },
  name: { fontSize: 18 },
  sentence: { marginTop: 9, fontSize: 14 },
  note: { marginBottom: 12 },
});

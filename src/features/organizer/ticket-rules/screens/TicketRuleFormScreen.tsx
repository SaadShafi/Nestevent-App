import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { InfoNote, RadioTile } from '@/components/ticketing';
import { AppText, Button, ConfirmDialog, Header, IconButton, Screen, Select, useToast } from '@/components/ui';
import type { TicketLink } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { ruleSummary } from '@/lib/ticketing';
import { colors } from '@/theme';

import { useBusy } from '../../event-wizard/useBusy';
import { useEventSetup } from '../../event-wizard/useRemoteSetup';

/** Would linking `from` → `to` create a cycle (A waits for B, B waits for A)? */
function createsCycle(from: string, to: string, links: Map<string, string>) {
  let cur: string | undefined = to;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    if (cur === from) return true;
    seen.add(cur);
    cur = links.get(cur);
  }
  return false;
}

/** Figma "Add Rule": controlled ticket, the ticket it depends on, and the condition. `?id` = controlled ticket (edit). */
export function TicketRuleFormScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id, eventId } = useLocalSearchParams<{ id?: string; eventId?: string }>();
  const { ticketTypes, patch } = useEventSetup(eventId);
  const existing = ticketTypes.find((t) => t.id === id && t.options?.link);

  const [controlled, setControlled] = useState<string | null>(existing?.id ?? null);
  const [dependency, setDependency] = useState<string | null>(existing?.options?.link?.ticketTypeId ?? null);
  const [condition, setCondition] = useState<TicketLink['condition']>(existing?.options?.link?.condition ?? 'sells_out');
  const [error, setError] = useState<string | undefined>();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const options = ticketTypes.map((t) => ({ value: t.id, label: t.name }));
  const controlledTt = ticketTypes.find((t) => t.id === controlled);
  const dependencyTt = ticketTypes.find((t) => t.id === dependency);
  const draftLink: TicketLink = { ticketTypeId: dependency ?? '', mode: existing?.options?.link?.mode ?? 'cant_buy_until', condition, active: true };

  const [saving, run] = useBusy();
  const save = async () => {
    let e: string | undefined;
    const links = new Map(ticketTypes.filter((t) => t.options?.link && t.id !== controlled).map((t) => [t.id, t.options!.link!.ticketTypeId]));
    if (!controlled) e = 'Choose the ticket type to control';
    else if (!dependency) e = 'Choose the ticket it depends on';
    else if (controlled === dependency) e = 'A ticket can’t depend on itself';
    else if (createsCycle(controlled, dependency, links)) e = 'These tickets would wait on each other forever';
    else if (!existing && controlledTt?.options?.link) e = `${controlledTt.name} already has a rule — edit it instead`;
    setError(e);
    if (e) {
      haptic.error();
      return;
    }
    const ok = await patch({
      ticketTypes: ticketTypes.map((t) => {
        // Moving the rule to another ticket clears it from the old one.
        if (existing && t.id === existing.id && t.id !== controlled) return { ...t, options: { ...t.options, link: undefined } };
        if (t.id === controlled) return { ...t, options: { ...t.options, link: { ...draftLink, active: t.options?.link?.active ?? true } } };
        return t;
      }),
    });
    if (!ok) return;
    haptic.success();
    toast(existing ? 'Rule updated' : 'Rule added', 'success');
    router.back();
  };

  const remove = async () => {
    if (!existing) return;
    haptic.medium();
    await patch({ ticketTypes: ticketTypes.map((t) => (t.id === existing.id ? { ...t, options: { ...t.options, link: undefined } } : t)) });
    router.back();
  };

  return (
    <Screen scroll footer={<Button title="Save Rule" variant="white" loading={saving} onPress={() => run(save)} />}>
      <Header
        title={existing ? 'Edit Rule' : 'Add Rule'}
        right={
          existing ? (
            <IconButton name="trash-outline" color={colors.danger} backgroundColor={colors.dangerSoft} onPress={() => setConfirmDelete(true)} accessibilityLabel="Delete rule" />
          ) : undefined
        }
      />

      <Select
        label="Ticket Type to Be Controlled"
        options={options}
        value={controlled}
        onChange={(v) => (setControlled(v), setError(undefined))}
        placeholder="Select ticket type"
        sheetTitle="Ticket to control"
      />
      <Select
        label="Dependency On"
        options={options.filter((o) => o.value !== controlled)}
        value={dependency}
        onChange={(v) => (setDependency(v), setError(undefined))}
        placeholder="Select ticket type"
        sheetTitle="Depends on"
      />

      <AppText variant="label" style={styles.label}>
        Condition
      </AppText>
      <View style={styles.row}>
        <RadioTile label="Sells Out" selected={condition === 'sells_out'} onPress={() => setCondition('sells_out')} style={styles.flex} tintLabel={false} />
        {/* Figma label; the rule waits for the other ticket's sales period to end. */}
        <RadioTile label="Can't Buy Until" selected={condition === 'sales_end'} onPress={() => setCondition('sales_end')} style={styles.flex} tintLabel={false} />
      </View>

      {error ? (
        <AppText variant="caption" color={colors.danger} style={styles.error}>
          {error}
        </AppText>
      ) : null}

      {controlledTt && dependencyTt && controlled !== dependency ? (
        <InfoNote icon="lock-open-outline" style={styles.preview}>
          <AppText variant="bodyMedium">Rule Preview{'\n'}</AppText>
          {ruleSummary(controlledTt, draftLink, dependencyTt, { automatically: true }).replace(' be unlocked ', ' be available ')}
        </InfoNote>
      ) : null}

      <ConfirmDialog
        visible={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete rule?"
        message={existing ? `${existing.name} will go on sale without waiting for another ticket.` : undefined}
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={remove}
      />
    </Screen>
  );
}

export default TicketRuleFormScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  label: { marginBottom: 10 },
  row: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  error: { marginTop: -8, marginBottom: 14, marginLeft: 6 },
  preview: { marginTop: 6 },
});

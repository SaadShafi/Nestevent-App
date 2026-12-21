import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { InfoNote, RadioTile } from '@/components/ticketing';
import { AppText, Button, Header, Icon, Input, Screen, useToast } from '@/components/ui';
import type { TicketGroup } from '@/data/types';
import { uid } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { colors } from '@/theme';

import { editorParams } from '../../shared/useEventSetup';
import { useEventSetup } from '../../event-wizard/useRemoteSetup';
import { WizardHeading } from '../../shared/WizardHeading';
import { useBusy } from '../../event-wizard/useBusy';

/** Figma "Create Ticket Group" — name, optional description and visibility. `?id` edits an existing group. */
export function TicketGroupFormScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id, eventId } = useLocalSearchParams<{ id?: string; eventId?: string }>();
  const { ticketGroups, patch } = useEventSetup(eventId);
  const existing = ticketGroups.find((g) => g.id === id);

  const [name, setName] = useState(existing?.name ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [visible, setVisible] = useState(existing?.visible ?? true);
  const [error, setError] = useState<string | undefined>();

  const [saving, run] = useBusy();
  const save = async () => {
    const n = name.trim();
    if (!n) {
      haptic.error();
      setError('Give the group a name');
      return;
    }
    if (ticketGroups.some((g) => g.id !== existing?.id && g.name.toLowerCase() === n.toLowerCase())) {
      haptic.error();
      setError('A group with this name already exists');
      return;
    }
    const group: TicketGroup = { id: existing?.id ?? uid('tg'), name: n, description: description.trim() || undefined, visible, ticketTypeIds: existing?.ticketTypeIds ?? [] };
    if (!(await patch({ ticketGroups: existing ? ticketGroups.map((g) => (g.id === group.id ? group : g)) : [...ticketGroups, group] }))) return;
    haptic.success();
    if (existing) {
      toast('Group updated', 'success');
      router.back();
    } else {
      // Next: pick the tickets that belong in the new group.
      router.replace({ pathname: '/organizer/create-event/manage-group', params: editorParams(eventId, { id: group.id }) });
    }
  };

  return (
    <Screen scroll keyboard footer={<Button title="Save Group" loading={saving} onPress={() => run(save)} />}>
      <Header left="back" />
      <WizardHeading title={existing ? 'Edit Ticket Group' : 'Create Ticket Group'} />

      <Input
        label="Group Name"
        placeholder="VIP Experience"
        value={name}
        onChangeText={(t) => {
          setName(t);
          if (error) setError(undefined);
        }}
        error={error}
        autoCapitalize="words"
      />
      <Input
        label="Description"
        labelHint="(Optional)"
        placeholder="Premium access with exclusive perks."
        value={description}
        onChangeText={setDescription}
        multiline
        maxLength={200}
        showCounter
      />

      <AppText variant="label" style={styles.label}>
        Group Visibility
      </AppText>
      <View style={styles.row}>
        <RadioTile
          label="Visible"
          selected={visible}
          onPress={() => setVisible(true)}
          left={<Icon name="eye-outline" size={22} color={visible ? colors.primary : colors.text} />}
          style={styles.flex}
        />
        <RadioTile
          label="Hidden"
          selected={!visible}
          onPress={() => setVisible(false)}
          left={<Icon name="eye-off-outline" size={22} color={!visible ? colors.primary : colors.text} />}
          style={styles.flex}
        />
      </View>
      <InfoNote icon="checkmark-circle">
        {visible ? 'Visible groups will be shown on the event page and checkout.' : 'Hidden groups and their tickets are not shown to guests.'}
      </InfoNote>
    </Screen>
  );
}

export default TicketGroupFormScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  label: { marginBottom: 10 },
  row: { flexDirection: 'row', gap: 10, marginBottom: 22 },
});

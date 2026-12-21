import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { IconBox } from '@/components/ticketing';
import { AppText, BottomSheet, Button, ConfirmDialog, EmptyState, Header, Icon, ListRow, Screen, Toggle } from '@/components/ui';
import type { CustomFee } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { feeSummary, isFeeEnabled } from '@/lib/ticketing';
import { colors, radius } from '@/theme';

import { editorParams, useSetupStep } from '../../shared/useEventSetup';
import { useEventSetup } from '../../event-wizard/useRemoteSetup';

/** Figma "Custom Checkout Fees" — list with on/off switch and a ⋮ menu (Edit / Delete). */
export function CustomFeesScreen({ eventId }: { eventId?: string } = {}) {
  const router = useRouter();
  const { checkout, patchCheckout, missing } = useEventSetup(eventId);
  const { wizard, footerLabel, finish } = useSetupStep('custom-fees', eventId);
  const [menuFor, setMenuFor] = useState<CustomFee | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CustomFee | null>(null);
  const fees = checkout.customFees;

  const openForm = (id?: string) => router.push({ pathname: '/organizer/create-event/custom-fee', params: editorParams(eventId, { id }) });
  const setFees = (next: CustomFee[]) => patchCheckout({ customFees: next });

  if (missing) return <MissingEvent title="Custom Checkout Fees" />;

  return (
    <Screen scroll footer={wizard ? <Button title={footerLabel} variant="white" onPress={finish} /> : undefined}>
      <Header title="Custom Checkout Fees" />
      <AppText secondary style={styles.intro}>
        Add additional fees that will be charged during ticket checkout.
      </AppText>
      <Button title="+ Add Custom Fee" variant="white" onPress={() => openForm()} style={styles.add} />

      {fees.length === 0 ? <EmptyState icon="pricetag-outline" title="No custom fees" message="Fees you add are shown to guests in the checkout breakdown." /> : null}

      {fees.map((f) => (
        <View key={f.id} style={styles.card}>
          <IconBox kind="fee" />
          <Pressable style={styles.flex} onPress={() => openForm(f.id)}>
            <AppText variant="h3" style={styles.name} numberOfLines={1}>
              {f.name}
            </AppText>
            <AppText variant="caption" secondary style={styles.sub}>
              {feeSummary(f)}
            </AppText>
          </Pressable>
          <Toggle
            value={isFeeEnabled(f)}
            onValueChange={(v) => {
              haptic.selection();
              setFees(fees.map((x) => (x.id === f.id ? { ...x, enabled: v } : x)));
            }}
          />
          <Pressable onPress={() => setMenuFor(f)} hitSlop={10} accessibilityLabel={`More options for ${f.name}`} style={styles.kebab}>
            <Icon name="ellipsis-vertical" size={20} color={colors.text} />
          </Pressable>
        </View>
      ))}

      <BottomSheet visible={!!menuFor} onClose={() => setMenuFor(null)} title={menuFor?.name}>
        <ListRow
          title="Edit fee"
          icon="pencil"
          onPress={() => {
            const f = menuFor;
            setMenuFor(null);
            if (f) setTimeout(() => openForm(f.id), 250);
          }}
        />
        <ListRow
          title="Delete fee"
          icon="trash-outline"
          danger
          onPress={() => {
            const f = menuFor;
            setMenuFor(null);
            if (f) setTimeout(() => setPendingDelete(f), 250);
          }}
        />
      </BottomSheet>

      <ConfirmDialog
        visible={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        title="Delete fee?"
        message={pendingDelete ? `"${pendingDelete.name}" will no longer be charged at checkout.` : undefined}
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={() => {
          if (!pendingDelete) return;
          haptic.medium();
          setFees(fees.filter((x) => x.id !== pendingDelete.id));
        }}
      />
    </Screen>
  );
}

export function MissingEvent({ title }: { title: string }) {
  return (
    <Screen>
      <Header title={title} />
      <EmptyState icon="alert-circle-outline" title="Event not found" message="This event may have been deleted." />
    </Screen>
  );
}

export default CustomFeesScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  intro: { marginTop: 4, marginBottom: 20, lineHeight: 21 },
  add: { marginBottom: 20 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    paddingVertical: 20,
    paddingLeft: 16,
    paddingRight: 12,
    marginBottom: 16,
  },
  name: { fontSize: 18, lineHeight: 23 },
  sub: { marginTop: 6 },
  kebab: { paddingHorizontal: 4 },
});

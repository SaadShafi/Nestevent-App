import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage, mapEvent } from '@/api';
import { saveDoorSalesSettings } from '@/api/ext/organizerBusiness';
import { CheckCircle, IconBox, RadioTile } from '@/components/ticketing';
import { AppText, BottomSheet, Button, Icon, Screen, Header, Toggle, useToast } from '@/components/ui';
import type { DoorPayment, DoorSalesSettings } from '@/data/types';
import { useEvent } from '@/hooks/useEvent';
import { haptic } from '@/lib/haptics';
import { useEventsStore } from '@/store';
import { colors, radius } from '@/theme';

import { MissingEvent } from '../../checkout-setup/screens/CustomFeesScreen';

export const DEFAULT_DOOR_SALES: DoorSalesSettings = { enabled: false, ticketTypeIds: [], payment: 'both', issuance: 'qr' };

const PAYMENT_LABEL: Record<DoorPayment, string> = { cash: 'Cash only', card: 'Card only', both: 'Cash, Card, or Both' };
const ISSUANCE_LABEL: Record<DoorSalesSettings['issuance'], string> = { qr: 'QR Code (Recommended)', printed: 'Printed ticket' };

/** Settings row: icon tile + title + value + chevron (Figma "Settings" list). */
function SettingRow({ icon, title, value, onPress, disabled }: { icon: ReactNode; title: string; value: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.setting, disabled && styles.disabled, pressed && styles.pressed]}>
      <View style={styles.settingIcon}>{icon}</View>
      <View style={styles.flex}>
        <AppText variant="bodyMedium">{title}</AppText>
        <AppText variant="caption" secondary style={styles.settingValue}>
          {value}
        </AppText>
      </View>
      <Icon name="chevron-forward" size={20} color={colors.text} />
    </Pressable>
  );
}

/** Figma "Door Sales (In-Person)" — enable switch + which tickets, payment methods and ticket issuance. */
export function DoorSalesScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const upsertEvent = useEventsStore((s) => s.upsertEvent);
  const [settings, setSettings] = useState<DoorSalesSettings>(event?.doorSales ?? DEFAULT_DOOR_SALES);
  const [sheet, setSheet] = useState<'tickets' | 'payment' | 'issuance' | null>(null);
  const [saving, setSaving] = useState(false);

  if (!event) return <MissingEvent title="Door Sales (In-Person)" />;

  const set = (p: Partial<DoorSalesSettings>) => setSettings((s) => ({ ...s, ...p }));
  const selectedNames = settings.ticketTypeIds.length
    ? event.ticketTypes.filter((t) => settings.ticketTypeIds.includes(t.id)).map((t) => t.name).join(', ')
    : 'All ticket types';

  const save = async () => {
    if (API_ENABLED) {
      // PATCH /events/:id { doorSales: { enabled, ticketTypeIds, tender } } (issuance is always QR on the server).
      setSaving(true);
      try {
        const dto = await saveDoorSalesSettings(event.id, { enabled: settings.enabled, ticketTypeIds: settings.ticketTypeIds, tender: settings.payment });
        const saved = mapEvent(dto).doorSales;
        upsertEvent({ ...event, doorSales: saved ? { ...saved, issuance: settings.issuance } : settings });
      } catch (e) {
        haptic.error();
        toast(errorMessage(e, 'Could not save door sales settings'), 'error');
        return;
      } finally {
        setSaving(false);
      }
    } else upsertEvent({ ...event, doorSales: settings });
    haptic.success();
    toast(settings.enabled ? 'Door sales enabled' : 'Door sales settings saved', 'success');
    if (settings.enabled) router.replace(`/organizer/event/${event.id}/door-sales-dashboard`);
    else router.back();
  };

  return (
    <Screen scroll footer={<Button title="Save Settings" variant="white" loading={saving} onPress={() => void save()} />}>
      <Header title="Door Sales (In-Person)" />

      <View style={styles.enable}>
        <IconBox kind="door" />
        <View style={styles.flex}>
          <AppText variant="h3" style={styles.enableTitle}>
            Enable Door Sales
          </AppText>
          <AppText variant="caption" secondary style={styles.enableSub}>
            Sell tickets at the venue
          </AppText>
        </View>
        <Toggle value={settings.enabled} onValueChange={(v) => (haptic.selection(), set({ enabled: v }))} />
      </View>

      <AppText variant="label" style={styles.label}>
        Settings
      </AppText>
      <SettingRow
        icon={<MaterialCommunityIcons name="ticket-confirmation-outline" size={24} color={colors.primary} />}
        title="Select Tickets to Sell"
        value={settings.ticketTypeIds.length ? selectedNames : 'Choose which ticket types can be sold at the door'}
        onPress={() => setSheet('tickets')}
        disabled={!settings.enabled}
      />
      <SettingRow
        icon={<MaterialCommunityIcons name="credit-card-outline" size={24} color={colors.primary} />}
        title="Payment Methods"
        value={PAYMENT_LABEL[settings.payment]}
        onPress={() => setSheet('payment')}
        disabled={!settings.enabled}
      />
      <SettingRow
        icon={<MaterialCommunityIcons name="qrcode" size={24} color={colors.primary} />}
        title="Ticket Issuance"
        value={ISSUANCE_LABEL[settings.issuance]}
        onPress={() => setSheet('issuance')}
        disabled={!settings.enabled}
      />

      {event.doorSales?.enabled ? (
        <Button
          title="Open Door Sales Dashboard"
          variant="outlinePrimary"
          onPress={() => router.push(`/organizer/event/${event.id}/door-sales-dashboard`)}
          style={styles.dashboard}
        />
      ) : null}

      <BottomSheet visible={sheet === 'tickets'} onClose={() => setSheet(null)} title="Select Tickets to Sell" scroll>
        <AppText variant="caption" secondary style={styles.sheetCopy}>
          Leave everything unselected to sell every ticket type at the door.
        </AppText>
        {event.ticketTypes.map((t) => {
          const on = settings.ticketTypeIds.includes(t.id);
          return (
            <Pressable
              key={t.id}
              onPress={() => {
                haptic.selection();
                set({ ticketTypeIds: on ? settings.ticketTypeIds.filter((x) => x !== t.id) : [...settings.ticketTypeIds, t.id] });
              }}
              style={styles.pickRow}>
              <CheckCircle checked={on} />
              <AppText variant="bodyMedium" style={styles.flex}>
                {t.name}
              </AppText>
              <AppText variant="caption" secondary>
                {t.price > 0 ? `$${t.price}` : 'Free'}
              </AppText>
            </Pressable>
          );
        })}
        <Button title="Done" variant="white" onPress={() => setSheet(null)} style={styles.sheetBtn} />
      </BottomSheet>

      <BottomSheet visible={sheet === 'payment'} onClose={() => setSheet(null)} title="Payment Methods">
        {(['both', 'cash', 'card'] as DoorPayment[]).map((p) => (
          <RadioTile key={p} label={PAYMENT_LABEL[p]} selected={settings.payment === p} onPress={() => (set({ payment: p }), setSheet(null))} style={styles.sheetTile} />
        ))}
      </BottomSheet>

      <BottomSheet visible={sheet === 'issuance'} onClose={() => setSheet(null)} title="Ticket Issuance">
        {(['qr', 'printed'] as const).map((k) => (
          <RadioTile key={k} label={ISSUANCE_LABEL[k]} selected={settings.issuance === k} onPress={() => (set({ issuance: k }), setSheet(null))} style={styles.sheetTile} />
        ))}
      </BottomSheet>
    </Screen>
  );
}

export default DoorSalesScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.45 },
  enable: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: colors.surface, borderRadius: radius.xl, padding: 17, marginTop: 14 },
  enableTitle: { fontSize: 18 },
  enableSub: { marginTop: 9, fontSize: 14 },
  label: { marginTop: 22, marginBottom: 10 },
  setting: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surface, borderRadius: radius.xl, padding: 15, marginBottom: 16, minHeight: 85 },
  settingIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.surfaceHigh, alignItems: 'center', justifyContent: 'center' },
  settingValue: { marginTop: 4, fontSize: 14, lineHeight: 17 },
  dashboard: { marginTop: 8 },
  sheetCopy: { marginBottom: 12 },
  pickRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  sheetBtn: { marginTop: 18 },
  sheetTile: { marginBottom: 10 },
});

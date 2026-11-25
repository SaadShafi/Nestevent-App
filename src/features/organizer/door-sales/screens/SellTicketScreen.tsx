import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RadioTile, SelectableSection, StatusPill } from '@/components/ticketing';
import { AppText, Button, EmptyState, Header, Screen, Stepper, useToast } from '@/components/ui';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { sectionMeta, ticketSections } from '@/lib/ticketing';
import { useTicketsStore } from '@/store';
import { useEvent } from '@/hooks/useEvent';
import { colors } from '@/theme';

import { isSoldOut, maxSelectable } from '@/features/checkout/ticketRules';
import { MissingEvent } from '../../checkout-setup/screens/CustomFeesScreen';

/** Figma "Sell Ticket" — pick tickets by group, quantity, Cash / Card, then issue. */
export function SellTicketScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const sellAtDoor = useTicketsStore((s) => s.sellAtDoor);

  const door = event?.doorSales;
  const paymentChoices = door?.payment === 'cash' ? (['cash'] as const) : door?.payment === 'card' ? (['card'] as const) : (['cash', 'card'] as const);

  const sections = useMemo(() => {
    if (!event) return [];
    const allowed = door?.ticketTypeIds.length ? new Set(door.ticketTypeIds) : null;
    const sellable = event.ticketTypes.filter((t) => t.enabled && (allowed ? allowed.has(t.id) : true));
    // Organizers can sell hidden-group tickets at the door, so keep every group.
    return ticketSections(sellable, event.ticketGroups).filter((s) => s.tickets.length);
  }, [event, door]);

  const [openKey, setOpenKey] = useState<string | null>(sections[0]?.key ?? null);
  const [selected, setSelected] = useState<string[]>([]);
  const [qty, setQty] = useState(1);
  const [payment, setPayment] = useState<'cash' | 'card'>(paymentChoices[0]);
  const [selling, setSelling] = useState(false);

  if (!event) return <MissingEvent title="Sell Ticket" />;

  const picked = event.ticketTypes.filter((t) => selected.includes(t.id));
  const maxQty = picked.length ? Math.min(...picked.map(maxSelectable)) : 10;
  const total = picked.reduce((n, t) => n + t.price * qty, 0);

  const toggle = (ttId: string) => {
    haptic.selection();
    setSelected((s) => (s.includes(ttId) ? s.filter((x) => x !== ttId) : [...s, ttId]));
  };

  const sell = () => {
    if (!picked.length) {
      haptic.error();
      toast('Select at least one ticket', 'error');
      return;
    }
    if (qty > maxQty) {
      haptic.error();
      toast(`Only ${maxQty} left for one of the selected tickets`, 'error');
      return;
    }
    setSelling(true);
    const tickets = sellAtDoor({
      eventId: event.id,
      lines: picked.map((t) => ({ ticketTypeId: t.id, ticketTypeName: t.name, qty, price: t.price })),
      payment,
    });
    haptic.success();
    router.replace({ pathname: '/organizer/event/[id]/ticket-issued', params: { id: event.id, tickets: tickets.map((t) => t.id).join(',') } });
  };

  return (
    <Screen
      scroll
      footer={<Button title={picked.length ? `Sell Ticket · ${formatCurrency(total, { decimals: 2 })}` : 'Sell Ticket'} loading={selling} onPress={sell} />}>
      <Header title="Sell Ticket" />

      {sections.length === 0 ? <EmptyState icon="ticket-outline" title="Nothing to sell" message="Choose door tickets in Door Sales settings." /> : null}

      {sections.map((s) => (
        <SelectableSection
          key={s.key}
          icon={s.group ? 'crown' : 'ticket'}
          title={s.title}
          meta={sectionMeta(s.tickets)}
          open={openKey === s.key}
          onToggleOpen={(o) => setOpenKey(o ? s.key : null)}
          rows={s.tickets.map((t) => {
            const out = isSoldOut(t);
            return { tt: t, selectable: !out, status: out ? <StatusPill label="Sold Out" /> : undefined };
          })}
          selectedIds={selected}
          qty={qty}
          maxQty={maxQty}
          onToggleTicket={toggle}
          onQty={setQty}
          stepper={(p) => <Stepper {...p} />}
        />
      ))}

      {sections.length ? (
        <>
          <AppText variant="label" style={styles.label}>
            Group Visibility
          </AppText>
          <View style={styles.row}>
            {paymentChoices.map((p) => (
              <RadioTile
                key={p}
                label={p === 'cash' ? 'Cash' : 'Card'}
                selected={payment === p}
                onPress={() => setPayment(p)}
                tintLabel={false}
                left={<MaterialCommunityIcons name={p === 'cash' ? 'cash' : 'credit-card-outline'} size={24} color={colors.text} />}
                style={styles.flex}
              />
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}

export default SellTicketScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  label: { marginTop: 10, marginBottom: 10 },
  row: { flexDirection: 'row', gap: 10 },
});

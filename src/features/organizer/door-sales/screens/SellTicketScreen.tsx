import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage, isApiError, newIdempotencyKey } from '@/api';
import { doorQuote, sellAtDoorRemote } from '@/api/ext/organizerBusiness';
import { RadioTile, SelectableSection, StatusPill } from '@/components/ticketing';
import { AppText, Button, EmptyState, Header, Input, Screen, Stepper, useToast } from '@/components/ui';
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

  // API mode (O10): server quote (face value + custom charges); `amountCollected` must equal it.
  const [quote, setQuote] = useState<{ total: number; totalDollars: number } | null>(null);
  const [quoteError, setQuoteError] = useState<string>();
  const [receipt, setReceipt] = useState('');
  const [receiptError, setReceiptError] = useState<string>();
  // One Idempotency-Key per sale attempt; a new cart / tender gets a new key.
  const idemKey = useRef(newIdempotencyKey());
  const cartKey = `${selected.join(',')}|${qty}`;
  useEffect(() => {
    idemKey.current = newIdempotencyKey();
    setQuote(null);
    setQuoteError(undefined);
    if (!API_ENABLED || !event || !selected.length) return;
    let alive = true;
    const t = setTimeout(() => {
      doorQuote(event.id, selected.map((ticketTypeId) => ({ ticketTypeId, qty }))).then(
        (q) => alive && setQuote(q),
        (e) => alive && setQuoteError(errorMessage(e, 'Could not price this sale')),
      );
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartKey, event?.id]);

  if (!event) return <MissingEvent title="Sell Ticket" />;

  const picked = event.ticketTypes.filter((t) => selected.includes(t.id));
  const maxQty = picked.length ? Math.min(...picked.map(maxSelectable)) : 10;
  const total = API_ENABLED ? (quote?.totalDollars ?? 0) : picked.reduce((n, t) => n + t.price * qty, 0);

  const sellRemote = async () => {
    if (!quote) {
      toast(quoteError ?? 'Still calculating the total…', quoteError ? 'error' : 'info');
      return;
    }
    if (payment === 'card' && !receipt.trim()) {
      setReceiptError('Enter the card terminal receipt number');
      haptic.error();
      return;
    }
    setSelling(true);
    try {
      const sale = await sellAtDoorRemote(
        event.id,
        {
          lines: picked.map((t) => ({ ticketTypeId: t.id, qty })),
          tender: payment,
          amountCollected: quote.total,
          receiptReference: payment === 'card' ? receipt.trim() : undefined,
        },
        idemKey.current,
      );
      idemKey.current = newIdempotencyKey();
      haptic.success();
      if (sale.replayed) toast('This sale was already recorded — showing its tickets', 'info');
      router.replace({ pathname: '/organizer/event/[id]/ticket-issued', params: { id: event.id, sale: sale.saleId } });
    } catch (e) {
      haptic.error();
      // 422 AMOUNT_MISMATCH (prices changed) → re-quote; 409 SOLD_OUT; 403 when not allowed to sell at the door.
      if (isApiError(e) && e.code === 'AMOUNT_MISMATCH') {
        setQuote(null);
        doorQuote(event.id, picked.map((t) => ({ ticketTypeId: t.id, qty }))).then(setQuote, () => undefined);
        toast('The total changed — check the new amount and collect it again', 'error');
      } else toast(errorMessage(e, 'Could not record the sale'), 'error');
    } finally {
      setSelling(false);
    }
  };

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
    if (API_ENABLED) {
      void sellRemote();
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
                onPress={() => {
                  setPayment(p);
                  idemKey.current = newIdempotencyKey();
                }}
                tintLabel={false}
                left={<MaterialCommunityIcons name={p === 'cash' ? 'cash' : 'credit-card-outline'} size={24} color={colors.text} />}
                style={styles.flex}
              />
            ))}
          </View>
          {API_ENABLED && payment === 'card' ? (
            <Input
              label="Terminal receipt #"
              placeholder="e.g. 004512"
              value={receipt}
              onChangeText={(t) => {
                setReceipt(t);
                setReceiptError(undefined);
              }}
              autoCapitalize="characters"
              maxLength={80}
              error={receiptError}
              containerStyle={styles.receipt}
            />
          ) : null}
          {API_ENABLED && picked.length ? (
            <AppText variant="caption" secondary style={styles.receipt}>
              {quoteError ?? (quote ? `Collect ${formatCurrency(quote.totalDollars, { decimals: 2 })} (tickets + event charges)` : 'Calculating total…')}
            </AppText>
          ) : null}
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
  receipt: { marginTop: 14 },
});

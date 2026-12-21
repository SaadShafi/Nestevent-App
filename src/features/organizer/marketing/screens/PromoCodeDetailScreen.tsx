import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';
import { deletePromoRemote, refreshPromo, togglePromoRemote } from '@/api/ext/organizerBusiness';
import { AppText, Button, ConfirmDialog, EmptyState, Header, IconButton, Screen, Select, useToast } from '@/components/ui';
import { useMyEvents } from '@/features/organizer/hooks';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { shareContent } from '@/lib/share';
import { useEventsStore, useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { StatsRow } from '../../components/StatsRow';
import { MarketingEventCard } from '../components/MarketingEventCard';
import { promoDiscountLabel } from '../components/PromoCard';
import { useRemoteSync } from '../useRemoteList';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Aug 1–29" or "Aug 1 – Sep 12" */
function schedule(starts: string, expires: string) {
  const s = new Date(starts);
  const e = new Date(expires);
  if (s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear()) return `${MONTHS[s.getMonth()]} ${s.getDate()}–${e.getDate()}`;
  return `${MONTHS[s.getMonth()]} ${s.getDate()} – ${MONTHS[e.getMonth()]} ${e.getDate()}`;
}

/** Promo Code Detail: stats, eligibility / schedule / usage, edit + pause, event assignment (or the fixed event). */
export function PromoCodeDetailScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id, eventId } = useLocalSearchParams<{ id: string; eventId?: string }>();
  const promo = useOrganizerStore((s) => s.promoCodes.find((p) => p.id === id));
  // Opened from an event's promo list → the event is fixed, so show it instead of the selector.
  const lockedEvent = useEventsStore((s) => (eventId ? s.events.find((e) => e.id === eventId) : undefined));
  const togglePromo = useOrganizerStore((s) => s.togglePromo);
  const updatePromo = useOrganizerStore((s) => s.updatePromo);
  const events = useMyEvents();
  const eventOptions = useMemo(() => events.map((e) => ({ value: e.id, label: e.title })), [events]);
  // API mode: fresh stats on focus; the code's event is fixed (the API cannot move a code to another event).
  const remote = useRemoteSync(() => refreshPromo(id), [id], 'Could not load this promo code');
  const promoEvent = useEventsStore((s) => (API_ENABLED && promo?.eventId ? s.events.find((e) => e.id === promo.eventId) : undefined));
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!promo) {
    return (
      <Screen>
        <Header title="Promo Code Detail" />
        <EmptyState
          icon="pricetag-outline"
          title={remote.enabled && remote.loading ? 'Loading…' : 'Promo code not found'}
          message={remote.error}
        />
      </Screen>
    );
  }

  return (
    <Screen scroll>
      <Header
        title="Promo Code Detail"
        right={
          <IconButton
            name="share-social-outline"
            onPress={() => {
              haptic.light();
              shareContent({
                title: `Promo code ${promo.code}`,
                message: `Use code ${promo.code} for ${promoDiscountLabel(promo)} on Nest tickets!`,
                url: `https://nest.app/promo/${promo.code}`,
              });
            }}
            accessibilityLabel="Share promo code"
          />
        }
      />
      <AppText variant="h1">{promo.code}</AppText>
      <AppText variant="caption" secondary style={styles.caption}>
        {promoDiscountLabel(promo)} · {promo.active ? 'Active' : 'Paused'}
      </AppText>

      <StatsRow
        style={styles.stats}
        items={[
          { value: String(promo.uses), label: 'Uses' },
          { value: formatCurrency(promo.revenue), label: 'Revenue' },
          { value: formatCurrency(promo.discounts), label: 'Discounts' },
          { value: `${promo.conversion.toFixed(1)}%`, label: 'Conversion' },
        ]}
      />

      <View style={styles.infoRow}>
        <InfoCard title="Eligible tickets" value={promo.eligible} />
        <InfoCard title="Schedule" value={schedule(promo.starts, promo.expires)} />
        <InfoCard title="Usage" value={`${promo.uses} / ${promo.usageLimit}`} />
      </View>

      <View style={styles.actions}>
        <Button
          title="Edit promo"
          variant="surface"
          size="sm"
          fullWidth={false}
          onPress={() => router.push(`/organizer/marketing/promo-codes/create?id=${promo.id}${lockedEvent ? `&eventId=${lockedEvent.id}` : ''}`)}
        />
        <Button
          title={promo.active ? 'Pause promo' : 'Resume promo'}
          variant="white"
          size="sm"
          fullWidth={false}
          loading={busy}
          onPress={async () => {
            if (API_ENABLED) {
              setBusy(true);
              try {
                await togglePromoRemote(promo.id, promo.active);
              } catch (e) {
                toast(errorMessage(e, 'Could not update the promo code'), 'error');
                return;
              } finally {
                setBusy(false);
              }
            } else togglePromo(promo.id);
            haptic.success();
            toast(promo.active ? 'Promo paused' : 'Promo resumed', 'success');
          }}
        />
        {API_ENABLED ? <Button title="Delete" variant="surface" size="sm" fullWidth={false} onPress={() => setConfirmDelete(true)} /> : null}
      </View>

      {lockedEvent || promoEvent ? (
        <MarketingEventCard event={(lockedEvent ?? promoEvent)!} />
      ) : API_ENABLED ? null : (
        <>
          <AppText variant="label" style={styles.selectLabel}>
            Select Event
          </AppText>
          <Select
            options={eventOptions}
            value={promo.eventId ?? null}
            placeholder="Select event"
            sheetTitle="Assign to event"
            onChange={(eventId) => {
              updatePromo({ ...promo, eventId });
              haptic.selection();
              toast('Promo assigned to event', 'success');
            }}
          />
        </>
      )}

      <ConfirmDialog
        visible={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete promo code?"
        message={`${promo.code} will stop working at checkout.`}
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={() =>
          deletePromoRemote(promo.id).then(
            () => {
              haptic.success();
              toast('Promo code deleted', 'success');
              router.back();
            },
            (e) => toast(errorMessage(e, 'Could not delete the promo code'), 'error'),
          )
        }
      />
    </Screen>
  );
}

function InfoCard({ title, value }: { title: string; value: string }) {
  return (
    <View style={styles.info}>
      <AppText variant="h3">{title}</AppText>
      <AppText variant="caption" secondary>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  caption: { marginTop: 2, marginBottom: 16 },
  stats: { marginBottom: 12 },
  infoRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  info: {
    flex: 1,
    minHeight: 92,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: '#2C2C3A',
    borderRadius: radius.md,
    padding: 14,
    gap: 6,
  },
  actions: { flexDirection: 'row', gap: 10, marginBottom: 28 },
  selectLabel: { marginBottom: 8 },
});

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet } from 'react-native';

import { syncPromoCodes } from '@/api/ext/organizerBusiness';
import { Button, EmptyState, Header, Screen } from '@/components/ui';
import { useEventsStore, useOrganizerStore } from '@/store';

import { MarketingEventCard } from '../components/MarketingEventCard';
import { PromoCard } from '../components/PromoCard';
import { useRemoteSync } from '../useRemoteList';

/** Promo codes list. With `?eventId=` (from the organizer's event screen) it shows only that event's codes. */
export function PromoCodesScreen() {
  const router = useRouter();
  const { eventId } = useLocalSearchParams<{ eventId?: string }>();
  const event = useEventsStore((s) => (eventId ? s.events.find((e) => e.id === eventId) : undefined));
  const allPromos = useOrganizerStore((s) => s.promoCodes);
  const promos = useMemo(() => (event ? allPromos.filter((p) => p.eventId === event.id) : allPromos), [allPromos, event]);
  const query = event ? `?eventId=${event.id}` : '';
  // API mode: promo codes belong to one event — load that event's codes (or every code of the org).
  const remote = useRemoteSync(() => syncPromoCodes(event?.id), [event?.id], 'Could not load promo codes');

  return (
    <Screen
      scroll
      footer={
        <Button
          title="Create promo"
          variant="white"
          onPress={() => router.push(`/organizer/marketing/promo-codes/create${query}`)}
        />
      }>
      <Header title="Promo codes" />
      {event ? <MarketingEventCard event={event} style={styles.event} /> : null}
      {promos.length === 0 ? (
        <EmptyState
          icon="pricetag-outline"
          title={remote.enabled && remote.loading ? 'Loading promo codes…' : remote.error ? 'Could not load promo codes' : 'No promo codes'}
          message={
            remote.error ?? (event ? 'Create a discount code for this event to boost sales.' : 'Create a discount campaign to boost sales.')
          }
        />
      ) : (
        promos.map((p) => (
          <PromoCard key={p.id} promo={p} onPress={() => router.push(`/organizer/marketing/promo-codes/${p.id}${query}`)} />
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  event: { marginBottom: 16 },
});

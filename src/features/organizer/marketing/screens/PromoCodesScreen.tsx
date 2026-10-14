import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet } from 'react-native';

import { Button, EmptyState, Header, Screen } from '@/components/ui';
import { useEventsStore, useOrganizerStore } from '@/store';

import { MarketingEventCard } from '../components/MarketingEventCard';
import { PromoCard } from '../components/PromoCard';

/** Promo codes list. With `?eventId=` (from the organizer's event screen) it shows only that event's codes. */
export function PromoCodesScreen() {
  const router = useRouter();
  const { eventId } = useLocalSearchParams<{ eventId?: string }>();
  const event = useEventsStore((s) => (eventId ? s.events.find((e) => e.id === eventId) : undefined));
  const allPromos = useOrganizerStore((s) => s.promoCodes);
  const promos = useMemo(() => (event ? allPromos.filter((p) => p.eventId === event.id) : allPromos), [allPromos, event]);
  const query = event ? `?eventId=${event.id}` : '';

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
          title="No promo codes"
          message={event ? 'Create a discount code for this event to boost sales.' : 'Create a discount campaign to boost sales.'}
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

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { API_ENABLED, openPromoterLink } from '@/api';
import { Button, EmptyState, Header, Screen } from '@/components/ui';

/**
 * Promoter / share links: `nesteventapp://e/{slug}?ref={code}` and the old `/r/{slug}/{ref}`.
 * API mode: POST /tracking/clicks records the click and resolves the event; the ref is kept so the order or RSVP
 * carries `trackingRef`. Then the event page replaces this screen.
 */
export function PromoterLinkScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ slug?: string; ref?: string }>();
  const slug = typeof params.slug === 'string' ? params.slug : '';
  const ref = typeof params.ref === 'string' ? params.ref : undefined;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!slug) return setFailed(true);
    if (!API_ENABLED) {
      router.replace('/');
      return;
    }
    let live = true;
    openPromoterLink(slug, ref)
      .then((eventId) => live && router.replace(`/event/${eventId}`))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [slug, ref, router]);

  return (
    <Screen>
      <Header title="Event" />
      {failed ? (
        <View style={styles.center}>
          <EmptyState icon="link-outline" title="Link not available" message="This event link is invalid or the event is no longer available." />
          <Button title="Explore events" variant="white" onPress={() => router.replace('/')} />
        </View>
      ) : (
        <ActivityIndicator style={styles.loading} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', gap: 16 },
  loading: { paddingVertical: 48 },
});

export default PromoterLinkScreen;

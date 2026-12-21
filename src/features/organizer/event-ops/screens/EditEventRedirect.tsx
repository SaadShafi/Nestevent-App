import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { isRemote, loadHostEvent, publishErrorMessage } from '@/api/ext/organizerEvents';
import { Screen, useToast } from '@/components/ui';
import { useEvent } from '@/hooks/useEvent';
import { useOrganizerStore } from '@/store';
import { colors } from '@/theme';

/**
 * /organizer/event/[id]/edit — loads the event into the wizard draft, then hands off to
 * Create Event step 1 in edit mode (EventDetailsFormScreen reads `?edit=<id>`).
 */
export function EditEventRedirect() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const loadDraftFromEvent = useOrganizerStore((s) => s.loadDraftFromEvent);
  const [ready, setReady] = useState(false);
  const toast = useToast();
  // API mode: load the host view first (face prices, rules, fees, questions) so the wizard edits server data.
  const [fetched, setFetched] = useState(!isRemote(id));

  useEffect(() => {
    if (!isRemote(id)) return;
    let alive = true;
    loadHostEvent(id)
      .catch((e) => alive && toast(publishErrorMessage(e), 'error'))
      .finally(() => alive && setFetched(true));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!fetched) return;
    if (event) loadDraftFromEvent(event);
    setReady(true);
    // Load once the host view is in: later store updates must not reset the draft being edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetched]);

  if (!ready) {
    return (
      <Screen>
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </Screen>
    );
  }
  if (!event) return <Redirect href="/(organizer)/(tabs)/events" />;
  return <Redirect href={`/organizer/create-event?edit=${event.id}`} />;
}

export default EditEventRedirect;

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});

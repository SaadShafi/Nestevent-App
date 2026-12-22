import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED } from '@/api';

import { syncDoorAccess } from '@/api/ext/organizerBusiness';
import { AppText, Button, EmptyState, Header, Icon, Screen } from '@/components/ui';
import { useEvent, useOrganization } from '@/hooks/useEvent';
import { doorEventIds, useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { EventOverview } from '../../event-ops/components/EventOverview';
import { useScanStats } from '../../event-ops/useScanStats';
import { useRemoteSync } from '../../marketing/useRemoteList';

/** Figma "View Event - Door Manager": read-only event details with only the Ticket Scanner action. */
export function DoorManagerEventScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const org = useOrganization(event?.organizationId);
  const invites = useOrganizerStore((s) => s.teamInvites);
  const allowed = useMemo(() => !!id && doorEventIds(invites).includes(id), [invites, id]);
  // API mode: refresh door assignments (the server also enforces 403 EVENT_NOT_ASSIGNED on scans).
  const remote = useRemoteSync(syncDoorAccess, [], 'Could not check your access');
  const { stats } = useScanStats(allowed ? id : undefined);

  if (!event || !allowed) {
    return (
      <Screen>
        <Header title="View Event" />
        <EmptyState
          icon="lock-closed-outline"
          title={remote.enabled && remote.loading ? 'Checking access…' : 'No access'}
          message={remote.error ?? "You're not a Door Manager for this event."}
        />
      </Screen>
    );
  }

  return (
    <EventOverview
      event={event}
      org={org}
      headerTitle=""
      footer={
        <View style={styles.footer}>
          {stats ? (
            <AppText variant="caption" secondary center>
              {stats.scanned} / {stats.total} checked in · {stats.remaining} to go
            </AppText>
          ) : null}
          {/* API: team members with canSellAtDoor may sell; the server answers 403 for everyone else. */}
          {API_ENABLED && event.doorSales?.enabled ? (
            <Button title="Sell at the door" variant="surface" onPress={() => router.push(`/organizer/event/${event.id}/sell-ticket`)} />
          ) : null}
          <Button
            title="Ticket Scanner"
            variant="white"
            left={<Icon name="scan" size={20} color={colors.textInverse} />}
            onPress={() => router.push(`/organizer/event/${event.id}/scan`)}
          />
        </View>
      }
    />
  );
}

export default DoorManagerEventScreen;

const styles = StyleSheet.create({
  footer: { gap: 10 },
});

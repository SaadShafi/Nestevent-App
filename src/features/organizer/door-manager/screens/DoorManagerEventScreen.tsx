import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';

import { Button, EmptyState, Header, Icon, Screen } from '@/components/ui';
import { useEvent, useOrganization } from '@/hooks/useEvent';
import { doorEventIds, useOrganizerStore } from '@/store';
import { colors } from '@/theme';

import { EventOverview } from '../../event-ops/components/EventOverview';

/** Figma "View Event - Door Manager": read-only event details with only the Ticket Scanner action. */
export function DoorManagerEventScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const org = useOrganization(event?.organizationId);
  const invites = useOrganizerStore((s) => s.teamInvites);
  const allowed = useMemo(() => !!id && doorEventIds(invites).includes(id), [invites, id]);

  if (!event || !allowed) {
    return (
      <Screen>
        <Header title="View Event" />
        <EmptyState icon="lock-closed-outline" title="No access" message="You're not a Door Manager for this event." />
      </Screen>
    );
  }

  return (
    <EventOverview
      event={event}
      org={org}
      headerTitle=""
      footer={
        <Button
          title="Ticket Scanner"
          variant="white"
          left={<Icon name="scan" size={20} color={colors.textInverse} />}
          onPress={() => router.push(`/organizer/event/${event.id}/scan`)}
        />
      }
    />
  );
}

export default DoorManagerEventScreen;

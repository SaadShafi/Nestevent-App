import { useLocalSearchParams } from 'expo-router';

import { TicketTypesScreen } from '../../event-wizard/screens/TicketTypesScreen';

/** Organizer View Event → Ticket types: add / edit / duplicate / reorder a live event's ticket types. */
export function EventTicketTypesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TicketTypesScreen eventId={id} />;
}

export default EventTicketTypesScreen;

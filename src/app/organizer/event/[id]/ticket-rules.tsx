import { useLocalSearchParams } from 'expo-router';

import { TicketRulesScreen } from '@/features/organizer/ticket-rules/screens/TicketRulesScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TicketRulesScreen eventId={id} />;
}

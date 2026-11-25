import { useLocalSearchParams } from 'expo-router';

import { ConfirmationMessageScreen } from '@/features/organizer/checkout-setup/screens/ConfirmationMessageScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ConfirmationMessageScreen eventId={id} />;
}

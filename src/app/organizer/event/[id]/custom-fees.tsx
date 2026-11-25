import { useLocalSearchParams } from 'expo-router';

import { CustomFeesScreen } from '@/features/organizer/checkout-setup/screens/CustomFeesScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <CustomFeesScreen eventId={id} />;
}

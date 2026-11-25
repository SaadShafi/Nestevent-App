import { useLocalSearchParams } from 'expo-router';

import { CheckoutQuestionsScreen } from '@/features/organizer/checkout-setup/screens/CheckoutQuestionsScreen';

export default function Route() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <CheckoutQuestionsScreen eventId={id} />;
}

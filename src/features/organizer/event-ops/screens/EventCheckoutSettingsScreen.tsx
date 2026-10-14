import { useLocalSearchParams } from 'expo-router';

import { CheckoutSetupScreen } from '../../event-wizard/screens/CheckoutSetupScreen';

/** Organizer View Event → Checkout settings: the wizard's Checkout setup bound to a live event. */
export function EventCheckoutSettingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <CheckoutSetupScreen eventId={id} />;
}

export default EventCheckoutSettingsScreen;

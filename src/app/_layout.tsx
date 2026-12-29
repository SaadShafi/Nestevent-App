import { Outfit_300Light, Outfit_400Regular, Outfit_500Medium, Outfit_600SemiBold, Outfit_700Bold } from '@expo-google-fonts/outfit';
import { Syne_700Bold, Syne_800ExtraBold } from '@expo-google-fonts/syne';
import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';

import { PushRouter } from '@/features/notifications/usePushRouting';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useSyncExternalStore } from 'react';
import { Alert, Linking, Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { bootstrapSession, onClientUpdateRequired } from '@/api';
import { DrawerHost } from '@/components/navigation/SideDrawer';
import { BlurTargetRoot, ShareSheetHost, ToastProvider } from '@/components/ui';
import { useAuthStore } from '@/store';
import { colors } from '@/theme';

/**
 * Screens that need a signed-in account. They sit inside `Stack.Protected guard={isAuthenticated}`: signing out
 * (or the session ending) removes them from the history, so neither the back swipe nor the browser's Back button
 * can return to them, and links to them open the entry route (`/` → login) instead.
 */
const SIGNED_IN_ROUTES = [
  'notifications',
  'messages/index',
  'messages/[id]',
  'settings/index',
  'settings/change-password',
  'profile/edit',
  'profile/friends',
  'profile/saved',
  'ticket/[id]',
  'post/[id]/edit',
  'create-post/details',
  'create-post/gallery',
  'create-post/success',
  'create-post/upload',
  'create-post/verified-event',
  'organizer/create-organization',
  'organizer/organization-success',
  'organizer/organization/[id]',
  'organizer/team-roles',
  'organizer/team/add',
  'organizer/team/invitation',
  'organizer/analytics/[eventId]',
  'organizer/wallet/index',
  'organizer/wallet/add-bank',
  'organizer/wallet/bank-accounts',
  'organizer/wallet/deposit',
  'organizer/wallet/select-card',
  'organizer/wallet/transactions',
  'organizer/marketing/boost/index',
  'organizer/marketing/boost/create',
  'organizer/marketing/promo-codes/index',
  'organizer/marketing/promo-codes/create',
  'organizer/marketing/promo-codes/[id]',
  'organizer/marketing/sms/index',
  'organizer/marketing/sms/audience',
  'organizer/marketing/sms/message',
  'organizer/marketing/tracking-links/index',
  'organizer/marketing/tracking-links/create',
  'organizer/marketing/tracking-links/[id]',
  ...[
    'index', 'ai-flyer', 'attendance', 'boost', 'checkout-question', 'checkout-questions', 'confirmation', 'custom-fee', 'custom-fees',
    'flyer', 'guest-list', 'invite-guests', 'manage-group', 'password', 'review', 'submitted', 'ticket-group', 'ticket-rule',
    'ticket-rules', 'ticket-type', 'ticket-types', 'visibility',
  ].map((n) => `organizer/create-event/${n}`),
  ...[
    'index', 'checkout-questions', 'complimentary', 'confirmation', 'custom-fees', 'door', 'door-sales', 'door-sales-dashboard', 'edit',
    'orders', 'refunds', 'sell-ticket', 'ticket-issued', 'ticket-rules', 'ticket-sent', 'ticket-types', 'ticket-validity',
    'validity-rule', 'waitlist',
  ].map((n) => `organizer/event/[id]/${n}`),
] as const;

/** True once the persisted auth store has loaded, so guards never judge a signed-in user by the empty default state. */
function useAuthHydrated() {
  return useSyncExternalStore(
    (cb) => useAuthStore.persist.onFinishHydration(cb),
    () => useAuthStore.persist.hasHydrated(),
  );
}

SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ duration: 300, fade: true });

const NestTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.primary,
    background: colors.bg,
    card: colors.bgElevated,
    text: colors.text,
    border: colors.border,
    notification: colors.primary,
  },
};

export default function RootLayout() {
  const authHydrated = useAuthHydrated();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const browseMode = useAuthStore((s) => s.browseMode);
  const [loaded, error] = useFonts({
    Syne_700Bold,
    Syne_800ExtraBold,
    Outfit_300Light,
    Outfit_400Regular,
    Outfit_500Medium,
    Outfit_600SemiBold,
    Outfit_700Bold,
  });

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});
  }, []);

  // Real backend (EXPO_PUBLIC_API_URL set): restore the session and load live data. No-op on mock builds.
  useEffect(() => {
    void bootstrapSession();
    let shown = false;
    return onClientUpdateRequired(() => {
      if (shown) return;
      shown = true;
      Alert.alert('Update required', 'This version of Nest is no longer supported. Please update the app to continue.', [
        { text: 'Update', onPress: () => void Linking.openURL(Platform.OS === 'ios' ? 'itms-apps://' : 'market://details?id=com.nestevent.app') },
      ]);
    });
  }, []);

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync().catch(() => {});
  }, [loaded, error]);

  if ((!loaded && !error) || !authHydrated) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <ThemeProvider value={NestTheme}>
            <ToastProvider>
              <StatusBar style="light" />
              <BlurTargetRoot>
                <DrawerHost>
                <Stack
                  screenOptions={{
                    headerShown: false,
                    contentStyle: { backgroundColor: colors.bg },
                    // iOS keeps the native push; Android gets a lighter slide so it feels platform-native.
                    animation: Platform.OS === 'ios' ? 'default' : 'slide_from_right',
                    gestureEnabled: true,
                  }}>
                  <Stack.Screen name="index" />
                  <Stack.Screen name="(auth)" options={{ animation: 'fade' }} />
                  {/* Guest tabs: a signed-in account, or "Browse Event" without one. */}
                  <Stack.Protected guard={isAuthenticated || browseMode}>
                    <Stack.Screen name="(guest)" options={{ animation: 'fade', gestureEnabled: false }} />
                  </Stack.Protected>
                  <Stack.Protected guard={isAuthenticated}>
                    <Stack.Screen name="(organizer)" options={{ animation: 'fade', gestureEnabled: false }} />
                    <Stack.Screen name="create-post/index" options={{ presentation: 'transparentModal', animation: 'fade' }} />
                    <Stack.Screen name="create-post/camera" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
                    <Stack.Screen name="delivery-address" options={{ presentation: 'modal' }} />
                    <Stack.Screen name="organizer/event/[id]/scan" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
                    {SIGNED_IN_ROUTES.map((name) => (
                      <Stack.Screen key={name} name={name} />
                    ))}
                  </Stack.Protected>
                  <Stack.Screen name="filter" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="event/[id]/cart" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="event/[id]/additional-info" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="event/[id]/checkout" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="event/[id]/terms" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="event/[id]/checkout-success" options={{ presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }} />
                  <Stack.Screen name="event/[id]/ticket-order" options={{ presentation: 'modal' }} />
                  <Stack.Screen name="event/[id]/review" options={{ animation: 'slide_from_bottom' }} />
                </Stack>
                <PushRouter />
                </DrawerHost>
                <ShareSheetHost />
              </BlurTargetRoot>
            </ToastProvider>
          </ThemeProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

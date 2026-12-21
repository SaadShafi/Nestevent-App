import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Linking } from 'react-native';

import { API_ENABLED, notificationsApi } from '@/api';
import { notificationTarget, type AppNotification } from '@/api/ext/guest';
import { useAuthStore } from '@/store';

type PushData = Record<string, string | undefined>;

/**
 * Opens the right screen when the user taps a push notification (A8: route on `data.type`; ids such as
 * `eventId`, `orderId`, `conversationId` are in `data`, all strings). Handles a tap that launched the app
 * and taps while it runs, from Firebase messaging and from expo-notifications. Marks the notification read.
 */
export function usePushRouting() {
  const router = useRouter();

  useEffect(() => {
    if (!API_ENABLED) return;
    const handled = new Set<string>();

    const open = (data: PushData | undefined) => {
      if (!data?.type) return;
      const key = data.notificationId ?? `${data.type}:${JSON.stringify(data)}`;
      if (handled.has(key)) return;
      handled.add(key);
      if (data.notificationId) void notificationsApi.read(data.notificationId).catch(() => undefined);
      const n = { id: data.notificationId ?? key, type: data.type, data: data as Record<string, string>, read: true } as unknown as AppNotification;
      const role = useAuthStore.getState().role === 'organizer' ? 'organizer' : 'guest';
      const target = notificationTarget(n, role);
      if (!target) return;
      if ('url' in target) void Linking.openURL(target.url).catch(() => undefined);
      else router.push(target as never);
    };

    const cleanups: (() => void)[] = [];

    // Firebase messaging (FCM): app opened from a notification, or tapped while in the background.
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const m = require('@react-native-firebase/messaging') as typeof import('@react-native-firebase/messaging');
      const messaging = m.getMessaging();
      // Give the navigator a moment to mount before routing from a cold start.
      void m.getInitialNotification(messaging).then((msg) => setTimeout(() => open(msg?.data as PushData | undefined), 800));
      cleanups.push(m.onNotificationOpenedApp(messaging, (msg) => open(msg.data as PushData | undefined)));
    } catch {
      // Not in this build.
    }

    // expo-notifications: covers Android notifications shown by the system tray and any local notifications.
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const N = require('expo-notifications') as typeof import('expo-notifications');
      const last = N.getLastNotificationResponse();
      if (last) setTimeout(() => open(last.notification.request.content.data as PushData), 800);
      const sub = N.addNotificationResponseReceivedListener((r) => open(r.notification.request.content.data as PushData));
      cleanups.push(() => sub.remove());
    } catch {
      // Expo Go / web.
    }

    return () => cleanups.forEach((c) => c());
  }, [router]);
}

/** Renders nothing; mount once inside the root navigator. */
export function PushRouter() {
  usePushRouting();
  return null;
}

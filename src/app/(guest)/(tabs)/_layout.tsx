import { Tabs, useRouter } from 'expo-router';
import { useMemo } from 'react';

import { FloatingTabBar, type TabConfig } from '@/components/navigation/FloatingTabBar';
import { useAuthStore, useChatStore } from '@/store';

export default function GuestTabs() {
  const router = useRouter();
  const firstName = useAuthStore((s) => s.user.firstName);
  const browseMode = useAuthStore((s) => s.browseMode);
  const unread = useChatStore((s) => s.conversations.reduce((n, c) => n + c.unread, 0));

  const tabs = useMemo<TabConfig[]>(
    () => [
      { name: 'home', label: 'Home', icon: 'tabHome' },
      { name: 'social', label: 'Social', icon: 'tabSocial' },
      { name: 'create', label: 'Create', icon: 'tabPlus', action: true },
      { name: 'inbox', label: 'Message', icon: 'message', badge: browseMode ? 0 : unread },
      { name: 'tickets', label: 'Tickets', icon: 'tabTicket' },
      { name: 'profile', label: 'Profile', icon: 'tabProfile' },
    ],
    [browseMode, unread],
  );

  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: '#0B0B0B' } }}
      tabBar={(props) => (
        <FloatingTabBar
          {...props}
          tabs={tabs}
          profileLabel={browseMode ? 'Profile' : firstName}
          onAction={() => router.push(browseMode ? '/(auth)/login' : '/create-post')}
        />
      )}>
      <Tabs.Screen name="home" />
      <Tabs.Screen name="social" />
      <Tabs.Screen name="create" options={{ href: null }} />
      <Tabs.Screen name="inbox" />
      <Tabs.Screen name="tickets" />
      <Tabs.Screen name="profile" />
      {/* Search is no longer a tab: it opens from the Home header (and Social / Tickets) via tabPath('search'). */}
      <Tabs.Screen name="search" options={{ href: null }} />
    </Tabs>
  );
}

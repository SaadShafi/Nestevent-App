import { Tabs } from 'expo-router';
import { useMemo } from 'react';

import { FloatingTabBar, type TabConfig } from '@/components/navigation/FloatingTabBar';
import { useAuthStore, useChatStore } from '@/store';

export default function OrganizerTabs() {
  const firstName = useAuthStore((s) => s.user.firstName);
  const unread = useChatStore((s) => s.conversations.reduce((n, c) => n + c.unread, 0));

  // Figma Organizer nav: Home, Social, Events, Tickets, Messages, Profile (organizers can buy tickets too).
  const tabs = useMemo<TabConfig[]>(
    () => [
      { name: 'home', label: 'Home', icon: 'tabHome' },
      { name: 'social', label: 'Social', icon: 'tabSocial' },
      { name: 'events', label: 'Events', icon: 'tabCalendar' },
      { name: 'tickets', label: 'Tickets', icon: 'tabTicket' },
      { name: 'inbox', label: 'Message', icon: 'message', badge: unread },
      { name: 'profile', label: 'Profile', icon: 'tabProfile' },
    ],
    [unread],
  );

  return (
    <Tabs
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: '#0B0B0B' } }}
      tabBar={(props) => <FloatingTabBar {...props} tabs={tabs} profileLabel={firstName} />}>
      <Tabs.Screen name="home" />
      <Tabs.Screen name="social" />
      <Tabs.Screen name="events" />
      <Tabs.Screen name="tickets" />
      <Tabs.Screen name="inbox" />
      <Tabs.Screen name="profile" />
      {/* Search is no longer a tab: it opens from the Dashboard header search button via tabPath('search'). */}
      <Tabs.Screen name="search" options={{ href: null }} />
    </Tabs>
  );
}

import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage } from '@/api';

import { HeaderGlassButton, HomeHeaderBar } from '@/components/HomeHeaderBar';
import { FigmaIcon } from '@/components/icons/FigmaIcon';
import { useAppDrawer } from '@/components/navigation/AppDrawer';
import { Button, EmptyState, Header, Icon, IconButton, Screen, SearchBar, useToast } from '@/components/ui';
import { LocationSheet } from '@/features/home/components/LocationSheet';
import { selectHasUnreadNotifications, useAuthStore, useChatStore } from '@/store';
import { colors } from '@/theme';
import { locationText } from '@/lib/location';

import { ConversationRow } from '../components/ConversationRow';
import { participantOf } from '../utils';

type Props = {
  /** Rendered as the Messages tab: drawer + location + bell header, no back button, tab bar padding. */
  asTab?: boolean;
};

/** Conversation list with search. Pushed at `/messages`, and the Messages tab (`inbox`) of both roles. */
export function MessagesScreen({ asTab = false }: Props) {
  const router = useRouter();
  const toast = useToast();
  const { openDrawer, drawer } = useAppDrawer();
  const conversations = useChatStore((s) => s.conversations);
  const markRead = useChatStore((s) => s.markRead);
  const hasUnreadNotifications = useChatStore(selectHasUnreadNotifications);
  const loadConversations = useChatStore((s) => s.loadConversations);
  const locationLabel = useAuthStore((s) => s.locationLabel);
  const isBrowse = useAuthStore((s) => s.browseMode && !s.isAuthenticated);
  const [query, setQuery] = useState('');
  const [locationOpen, setLocationOpen] = useState(false);
  // API mode: list state of GET /conversations (first load spinner, pull-to-refresh, error).
  const [loading, setLoading] = useState(API_ENABLED && conversations.length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (pull = false) => {
      if (!API_ENABLED || isBrowse) return;
      if (pull) setRefreshing(true);
      try {
        await loadConversations();
        setError(null);
      } catch (e) {
        setError(errorMessage(e, 'Could not load your messages'));
        if (pull) toast(errorMessage(e, 'Could not load your messages'), 'error');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [loadConversations, isBrowse, toast],
  );

  // Refresh on every visit: realtime keeps it live while open, this catches up after the app was away.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const data = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...conversations]
      .filter((c) => !q || participantOf(c).displayName.toLowerCase().includes(q))
      .sort((a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime());
  }, [conversations, query]);

  // Figma "Messages" tab: same bar as Search (drawer button + location + bell) on black.
  const header = asTab ? (
    <View style={styles.topBar}>
      <HomeHeaderBar
        caption="Your location"
        location={locationText(locationLabel)}
        onLocationPress={() => setLocationOpen(true)}
        left={
          <HeaderGlassButton dark onPress={openDrawer} accessibilityLabel="Open menu">
            <Icon name="menu-outline" size={22} color={colors.white} />
          </HeaderGlassButton>
        }
        right={
          <HeaderGlassButton dark onPress={() => router.push('/notifications')} accessibilityLabel="Notifications" badge={hasUnreadNotifications}>
            <FigmaIcon name="bell" size={20} color={colors.white} />
          </HeaderGlassButton>
        }
      />
    </View>
  ) : (
    <Header
      title="Messages"
      right={
        <IconButton
          name="information-circle"
          onPress={() => toast('Messages are end-to-end private between you and the organizer.', 'info')}
          accessibilityLabel="About messages"
        />
      }
    />
  );

  if (asTab && isBrowse) {
    return (
      <Screen withTabBar glow>
        {header}
        <View style={styles.center}>
          <EmptyState icon="chatbubbles-outline" title="Sign in to see your messages" message="Chat with organizers and friends once you have an account." />
          <Button title="Sign In" variant="white" fullWidth={false} onPress={() => router.push('/(auth)/login')} />
        </View>
        <LocationSheet visible={locationOpen} onClose={() => setLocationOpen(false)} />
        {drawer}
      </Screen>
    );
  }

  return (
    <Screen glow withTabBar={asTab}>
      {header}
      <SearchBar tone="dark" value={query} onChangeText={setQuery} containerStyle={styles.search} />
      <FlatList
        data={data}
        keyExtractor={(c) => c.id}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        refreshControl={API_ENABLED ? <RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.primary} /> : undefined}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={colors.primary} style={styles.loading} />
          ) : error && conversations.length === 0 ? (
            <View style={styles.center}>
              <EmptyState icon="cloud-offline-outline" title="Couldn't load messages" message={error} />
              <Button title="Try Again" variant="white" fullWidth={false} onPress={() => void load()} />
            </View>
          ) : (
            <EmptyState icon="chatbubbles-outline" title="No conversations" message="Messages with organizers and friends will show up here." />
          )
        }
        renderItem={({ item }) => (
          <ConversationRow
            conversation={item}
            onPress={() => {
              markRead(item.id);
              router.push({ pathname: '/messages/[id]', params: { id: item.id } });
            }}
          />
        )}
      />
      {asTab ? (
        <>
          <LocationSheet visible={locationOpen} onClose={() => setLocationOpen(false)} />
          {drawer}
        </>
      ) : null}
    </Screen>
  );
}

/** Route component for the `inbox` tab of both tab groups. */
export function MessagesTabScreen() {
  return <MessagesScreen asTab />;
}

export default MessagesScreen;

const styles = StyleSheet.create({
  topBar: { marginTop: 8, marginBottom: 20 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  search: { marginBottom: 8 },
  list: { paddingBottom: 32 },
  loading: { marginTop: 48 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.borderSoft },
});

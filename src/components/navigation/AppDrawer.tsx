import { type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, Avatar, IconButton } from '@/components/ui';
import { useAuthStore } from '@/store';

import { useDrawerApi } from './SideDrawer';

/**
 * Side menu shared by every tab screen. The drawer itself (and its logout confirmation) is rendered once by
 * <DrawerHost> in the root layout; `drawer` is kept for existing call sites and renders nothing.
 *
 *   const { openDrawer, drawer } = useAppDrawer();
 *   ...
 *   <IconButton name="menu-outline" onPress={openDrawer} />
 *   {drawer}
 */
export function useAppDrawer() {
  const { openDrawer } = useDrawerApi();
  return { openDrawer, drawer: null };
}

/**
 * Standard tab header: hamburger + avatar + name on the left, action buttons on the right
 * (Social / Tickets / Profile tabs in the Figma).
 */
export function TabHeader({ onMenu, right, subtitle }: { onMenu: () => void; right?: ReactNode; subtitle?: string }) {
  const user = useAuthStore((s) => s.user);
  return (
    <View style={styles.row}>
      <IconButton name="menu-outline" onPress={onMenu} accessibilityLabel="Open menu" />
      <Avatar uri={user.avatar} size={40} />
      <View style={styles.name}>
        <AppText variant="title" numberOfLines={1}>
          {user.displayName}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" secondary numberOfLines={1}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <View style={styles.right}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 56, marginBottom: 8 },
  name: { flex: 1 },
  right: { flexDirection: 'row', gap: 8 },
});

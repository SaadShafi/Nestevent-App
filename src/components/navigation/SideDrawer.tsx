import { LinearGradient } from 'expo-linear-gradient';
import { usePathname, useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, BackHandler, Easing, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { AppText, ConfirmDialog, Icon, NestLogo, useToast } from '@/components/ui';
import { OrganizationSwitcherSheet } from '@/features/organizer/organization/components/OrganizationSwitcherSheet';
import { useHasOrganization } from '@/features/organizer/organization/hasOrganization';
import { useOrganizationSwitcher } from '@/features/organizer/organization/useOrganizationSwitcher';
import { haptic } from '@/lib/haptics';
import { useAuthStore } from '@/store';
import { fonts } from '@/theme';

import { DrawerIcon, type DrawerIconName } from './DrawerIcon';

type Item = { label: string; icon: DrawerIconName; href: string };

/** Drawer entries; Dashboard / Profile resolve to the current role's tab group. */
function menuItems(role: string | null): Item[] {
  const tabs = role === 'organizer' ? '/(organizer)/(tabs)' : '/(guest)/(tabs)';
  return [
    { label: 'Dashboard', icon: 'dashboard', href: `${tabs}/home` },
    { label: 'Support', icon: 'support', href: '/settings/support' },
    { label: 'Setting', icon: 'setting', href: '/settings' },
    { label: 'Terms & Condition', icon: 'terms', href: '/settings/terms' },
    { label: 'Privacy Policy', icon: 'privacy', href: '/settings/privacy' },
    { label: "FAQ's", icon: 'faq', href: '/settings/faq' },
    { label: 'Profile', icon: 'profile', href: `${tabs}/profile` },
  ];
}

// Figma "Welcome To Inspired" drawer (Organizer 61:21031 / Guest 61:14227), measured on the 375pt frame.
const BG = '#0C0C0D';
const WHITE = '#FCFCFC';
const LOGOUT_RED = '#FF5555';
/** The app screen slides right by 210pt at full size (no scaling) with an orange glow on its left edge. */
const CARD_OFFSET = 210 / 375;
const CARD_RADIUS = 34;
const GLOW = '#EC6400';

type DrawerApi = { openDrawer: () => void; closeDrawer: () => void };

const DrawerContext = createContext<DrawerApi | null>(null);

export function useDrawerApi() {
  const api = useContext(DrawerContext);
  if (!api) throw new Error('useDrawerApi must be used inside <DrawerHost>');
  return api;
}

/**
 * Push-style side menu: the whole app (children) slides right into a rounded card while the menu sits
 * underneath on the dark background, as in the Figma drawer. Mounted once around the root Stack.
 */
export function DrawerHost({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const signOut = useAuthStore((s) => s.signOut);
  const setRole = useAuthStore((s) => s.setRole);
  const becomeOrganizer = useAuthStore((s) => s.becomeOrganizer);
  const hasOrganization = useHasOrganization();
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const openRef = useRef(false);

  const openDrawer = useCallback(() => {
    haptic.light();
    openRef.current = true;
    progress.stopAnimation();
    setOpen(true);
    Animated.timing(progress, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [progress]);

  const closeDrawer = useCallback(
    (after?: () => void) => {
      openRef.current = false;
      progress.stopAnimation();
      Animated.timing(progress, { toValue: 0, duration: 260, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
        // Re-opened while closing: keep the menu. (Without this check the menu unmounted while the app card stayed
        // slid to the right with touches disabled — the "frozen screen / side menu stops responding" bug.)
        if (!finished && openRef.current) return;
        progress.setValue(0);
        setOpen(false);
        after?.();
      });
    },
    [progress],
  );

  // Any navigation that happens while the menu is open (a payment redirect, a push notification, a session that
  // ended) closes it at once, so the app underneath never stays slid aside without receiving touches.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (!openRef.current && !open) return;
    openRef.current = false;
    progress.stopAnimation();
    progress.setValue(0);
    setOpen(false);
  }, [pathname, open, progress]);

  /** Leave every pushed screen and land on a role's tabs. */
  const resetTo = useCallback(
    (href: '/(guest)/(tabs)/home' | '/(organizer)/(tabs)/home') => {
      if (router.canDismiss()) router.dismissAll();
      router.replace(href);
    },
    [router],
  );

  const switchView = useCallback(
    (to: 'guest' | 'organizer') => {
      if (to === 'guest') {
        setRole('guest');
        toast('Switched to Guest View', 'info');
        resetTo('/(guest)/(tabs)/home');
      } else if (hasOrganization) {
        becomeOrganizer();
        toast('Switched to Organizer View', 'info');
        resetTo('/(organizer)/(tabs)/home');
      } else {
        // No organization yet: create one first (the view flips on Organization Success).
        router.push('/organizer/create-organization');
      }
    },
    [becomeOrganizer, hasOrganization, resetTo, router, setRole, toast],
  );

  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeDrawer();
      return true;
    });
    return () => sub.remove();
  }, [open, closeDrawer]);

  const api = useMemo<DrawerApi>(() => ({ openDrawer, closeDrawer: () => closeDrawer() }), [openDrawer, closeDrawer]);

  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [0, width * CARD_OFFSET] });

  return (
    <DrawerContext.Provider value={api}>
      <View style={styles.root}>
        {open ? (
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
            <DrawerMenu
              onNavigate={(href) => closeDrawer(() => router.push(href as never))}
              onClose={() => closeDrawer()}
              onLogout={() => closeDrawer(() => setConfirmLogout(true))}
              onSwitchView={(to) => closeDrawer(() => switchView(to))}
              onSwitchOrganization={() => closeDrawer(() => setSwitcherOpen(true))}
            />
          </Animated.View>
        ) : null}

        <Animated.View style={[styles.card, { transform: [{ translateX }] }]}>
          {open ? (
            <Animated.View pointerEvents="none" style={[styles.glow, { opacity: progress }]}>
              <LinearGradient
                colors={['rgba(236,100,0,0)', 'rgba(236,100,0,0.12)', 'rgba(236,100,0,0.24)']}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          ) : null}
          {/* While open the app underneath must not receive touches — native screens on Android otherwise win the hit test. */}
          <View style={[styles.cardClip, open && styles.cardRounded]} pointerEvents={open ? 'none' : 'auto'}>
            {children}
          </View>
        </Animated.View>

        {/* While open the visible slice of the app card is a "tap to close" target, like the Figma prototype. It sits
            outside the translated card: inside it, Android's native screens won the hit test and got the tap. */}
        {open ? (
          <Pressable
            style={[styles.cardCatcher, { left: width * CARD_OFFSET }]}
            onPress={() => closeDrawer()}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
          />
        ) : null}
      </View>

      <OrganizationSwitcherSheet
        visible={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        onSwitched={() => {
          setSwitcherOpen(false);
          // Switching organizations always opens Organizer View on the picked one.
          if (useAuthStore.getState().role !== 'organizer') becomeOrganizer();
          resetTo('/(organizer)/(tabs)/home');
        }}
        onCreate={() => {
          setSwitcherOpen(false);
          router.push('/organizer/create-organization');
        }}
      />

      <ConfirmDialog
        visible={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        placement="bottom"
        title="Logout"
        message="Are you sure you want to log out?"
        confirmLabel="Yes Logout"
        onConfirm={() => {
          signOut();
          router.replace('/');
        }}
      />
    </DrawerContext.Provider>
  );
}

type DrawerMenuProps = {
  onNavigate: (href: string) => void;
  onClose: () => void;
  onLogout: () => void;
  onSwitchView: (to: 'guest' | 'organizer') => void;
  onSwitchOrganization: () => void;
};

function DrawerMenu({ onNavigate, onClose, onLogout, onSwitchView, onSwitchOrganization }: DrawerMenuProps) {
  const insets = useSafeAreaInsets();
  const role = useAuthStore((s) => s.role);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const hasOrganization = useHasOrganization();
  const { organizations, active } = useOrganizationSwitcher();
  const items = menuItems(role);
  const isOrganizer = role === 'organizer';

  return (
    <View style={[styles.menu, { paddingTop: insets.top + 10, paddingBottom: Math.max(insets.bottom - 23, 11) }]}>
      <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close menu" style={styles.close}>
        <Svg width={38} height={38} viewBox="0 0 38 38">
          <Circle cx={19} cy={19} r={19} fill="#000" fillOpacity={0.18} />
          <Path
            d="M15.17 13.81 19 17.64l3.81-3.81a.99.99 0 0 1 1.36-.01.99.99 0 0 1 .02 1.37L20.33 19l3.86 3.86a.99.99 0 0 1-.72 1.6.95.95 0 0 1-.69-.27L19 20.36l-3.82 3.82a.99.99 0 0 1-1.37.01.99.99 0 0 1-.27-.73.95.95 0 0 1 .27-.65L17.67 19l-3.86-3.86a.99.99 0 0 1 .72-1.6c.24 0 .47.1.64.27Z"
            fill="#F7F5F2"
          />
        </Svg>
      </Pressable>

      <NestLogo size={72} style={styles.logo} />
      <AppText style={styles.welcome}>Welcome{'\n'}To Inspired</AppText>

      <View style={styles.items}>
        {items.map((it) => (
          <Pressable
            key={it.label}
            onPress={() => onNavigate(it.href)}
            hitSlop={{ top: 13, bottom: 13 }}
            accessibilityRole="button"
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
            <DrawerIcon name={it.icon} size={it.icon === 'dashboard' ? 18 : 16} color={WHITE} />
            <AppText style={styles.itemLabel}>{it.label}</AppText>
          </Pressable>
        ))}
      </View>

      {isAuthenticated ? (
        <View style={styles.switches}>
          {/* Guest View ⇄ Organizer View (moved here from Settings so it is easy to find). */}
          <Pressable
            onPress={() => onSwitchView(isOrganizer ? 'guest' : 'organizer')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.switchRow, pressed && styles.pressed]}>
            <Icon name={isOrganizer ? 'person-outline' : 'briefcase-outline'} size={18} color={GLOW} />
            <AppText style={styles.itemLabel}>
              {isOrganizer ? 'Switch to Guest View' : hasOrganization ? 'Switch to Organizer View' : 'Become an Organizer'}
            </AppText>
          </Pressable>
          {hasOrganization && organizations.length > 0 ? (
            <Pressable
              onPress={onSwitchOrganization}
              accessibilityRole="button"
              accessibilityLabel="Switch organization"
              style={({ pressed }) => [styles.switchRow, pressed && styles.pressed]}>
              <Icon name="swap-horizontal-outline" size={18} color={GLOW} />
              <View style={styles.flex}>
                <AppText style={styles.itemLabel} numberOfLines={1}>
                  {organizations.length > 1 ? 'Switch Organization' : 'My Organization'}
                </AppText>
                {active ? (
                  <AppText style={styles.switchSub} numberOfLines={1}>
                    {active.name}
                  </AppText>
                ) : null}
              </View>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <View style={styles.flex} />

      <Pressable
        onPress={onLogout}
        accessibilityRole="button"
        accessibilityLabel="Logout"
        style={({ pressed }) => [styles.logout, pressed && styles.pressed]}>
        <Svg width={15} height={15} viewBox="0 0 16.41 16.41">
          <Path
            d="M6.33 8.2h9.37m-2.81 2.82 2.81-2.82-2.81-2.81"
            stroke={LOGOUT_RED}
            strokeWidth={1.41}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <Path
            d="M.7 8.2A7.5 7.5 0 0 1 8.2.7m0 15A7.48 7.48 0 0 1 2.35 12.9"
            stroke={LOGOUT_RED}
            strokeWidth={1.41}
            strokeLinecap="round"
            fill="none"
          />
        </Svg>
        <AppText style={styles.logoutLabel}>Logout</AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  card: { flex: 1 },
  cardClip: { flex: 1, overflow: 'hidden' },
  cardRounded: { borderRadius: CARD_RADIUS },
  cardCatcher: { position: 'absolute', top: 0, right: 0, bottom: 0, zIndex: 10, elevation: 10 },
  // Figma: box-shadow 57px -10px 150px 7px #EC6400 — a wide orange bloom that only shows left of the card.
  glow: { position: 'absolute', top: 0, bottom: 0, left: -90, width: 90 },
  menu: { flex: 1, backgroundColor: BG, paddingHorizontal: 16 },
  close: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  logo: { marginTop: 16 },
  // Figma: Gilroy Regular 30/38, #FCFCFC. Gilroy isn't bundled — Outfit is the app's closest geometric match.
  welcome: { marginTop: 22, marginLeft: 5, fontFamily: fonts.regular, fontSize: 30, lineHeight: 38, letterSpacing: 0, color: WHITE },
  items: { marginTop: 22, marginLeft: 6, gap: 26 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 17, alignSelf: 'flex-start' },
  // Figma: Gilroy Medium 14, #FCFCFC.
  itemLabel: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 17, color: WHITE },
  pressed: { opacity: 0.7 },
  flex: { flex: 1 },
  switches: { marginTop: 28, marginLeft: 6, marginRight: 40, gap: 10 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: 'rgba(236,100,0,0.12)',
    alignSelf: 'stretch',
  },
  switchSub: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 15, color: 'rgba(252,252,252,0.6)' },
  logout: {
    width: 163,
    height: 46,
    borderRadius: 16,
    backgroundColor: 'rgba(255,85,85,0.15)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 20,
  },
  // Figma: Gilroy Bold 16, #FF5555.
  logoutLabel: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 20, color: LOGOUT_RED },
});

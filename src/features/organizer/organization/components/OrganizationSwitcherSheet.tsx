import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Avatar, BottomSheet, Icon } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { colors } from '@/theme';

import { useOrganizationSwitcher } from '../useOrganizationSwitcher';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Called after an organization was picked (the caller opens Organizer View). */
  onSwitched: (organizationId: string) => void;
  /** "Create New Organization" row. */
  onCreate: () => void;
};

/** "Switch Organization" pop-up from the side menu: every organization I run, the current one checked. */
export function OrganizationSwitcherSheet({ visible, onClose, onSwitched, onCreate }: Props) {
  const { organizations, active, setActive } = useOrganizationSwitcher();

  const pick = (id: string) => {
    haptic.selection();
    setActive(id);
    onSwitched(id);
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Switch Organization" scroll>
      {organizations.map((o) => {
        const current = o.id === active?.id;
        return (
          <Pressable
            key={o.id}
            onPress={() => pick(o.id)}
            accessibilityRole="button"
            accessibilityState={{ selected: current }}
            style={({ pressed }) => [styles.row, current && styles.rowActive, pressed && styles.pressed]}>
            <Avatar uri={o.logo} size={40} />
            <View style={styles.text}>
              <AppText variant="title" numberOfLines={1}>
                {o.name}
              </AppText>
              {o.type ? (
                <AppText variant="caption" secondary numberOfLines={1}>
                  {o.type}
                </AppText>
              ) : null}
            </View>
            {current ? <Icon name="checkmark-circle" size={22} color={colors.primary} /> : null}
          </Pressable>
        );
      })}
      <Pressable
        onPress={() => {
          haptic.light();
          onCreate();
        }}
        accessibilityRole="button"
        style={({ pressed }) => [styles.row, styles.create, pressed && styles.pressed]}>
        <View style={styles.plus}>
          <Icon name="add" size={22} color={colors.primary} />
        </View>
        <AppText variant="title" style={styles.text}>
          Create New Organization
        </AppText>
      </Pressable>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 8,
    backgroundColor: colors.surface,
  },
  rowActive: { borderColor: colors.primary },
  create: { backgroundColor: 'transparent', borderColor: colors.border, borderStyle: 'dashed' },
  plus: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  text: { flex: 1 },
  pressed: { opacity: 0.7 },
});

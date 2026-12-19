import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { AppText, Button, EmptyState, Header, Screen } from '@/components/ui';
import { USERS } from '@/data/mock';
import { haptic } from '@/lib/haptics';
import { useOrganizerStore } from '@/store';
import { colors, fonts, radius } from '@/theme';

/** People an organizer can invite: everyone on Nest except organizers / promoters. */
const PEOPLE = USERS.filter((u) => u.role !== 'organizer' && u.kind !== 'promoter');

/**
 * Figma "Invite Guests" (Event Visibility → Invite-Only): search by name, phone or email and toggle
 * Invite / Invited. Done continues to Attendance Model; `?return=1` (Review / edit) goes back.
 */
export function InviteGuestsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ return?: string }>();
  const saved = useOrganizerStore((s) => s.draft.invitedUserIds);
  const setDraft = useOrganizerStore((s) => s.setDraft);
  const [invited, setInvited] = useState<string[]>(saved ?? []);
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    if (!q) return PEOPLE;
    return PEOPLE.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (digits.length >= 3 && u.phone.replace(/\D/g, '').includes(digits)),
    );
  }, [query]);

  const toggle = (id: string) => {
    haptic.selection();
    setInvited((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const done = () => {
    setDraft({ invitedUserIds: invited });
    haptic.success();
    if (params.return === '1') router.back();
    else router.push('/organizer/create-event/attendance');
  };

  return (
    <Screen scroll keyboard footer={<Button title="Done" variant="white" onPress={done} />}>
      <Header title="Invite Guests" />
      <View style={styles.search}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search By Name, Phone, Email"
          placeholderTextColor={colors.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={styles.searchInput}
          accessibilityLabel="Search guests"
        />
      </View>

      {rows.length === 0 ? <EmptyState icon="people-outline" title="No people found" message="Try a different name, phone or email." /> : null}

      {rows.map((u) => {
        const on = invited.includes(u.id);
        return (
          <View key={u.id} style={styles.row}>
            <Image source={{ uri: u.avatar }} style={styles.avatar} contentFit="cover" transition={150} />
            <AppText variant="title" style={styles.flex} numberOfLines={1}>
              {u.displayName}
            </AppText>
            <Pressable
              onPress={() => toggle(u.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={on ? `Remove invite for ${u.displayName}` : `Invite ${u.displayName}`}
              style={[styles.pill, on ? styles.pillOn : styles.pillOff]}>
              <AppText variant="captionMedium" color={on ? colors.black : colors.text}>
                {on ? 'Invited' : 'Invite'}
              </AppText>
            </Pressable>
          </View>
        );
      })}
    </Screen>
  );
}

export default InviteGuestsScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  search: { height: 46, borderRadius: radius.pill, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, justifyContent: 'center', marginBottom: 14 },
  searchInput: { color: colors.text, fontFamily: fonts.regular, fontSize: 14, height: '100%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 9 },
  avatar: { width: 50, height: 50, borderRadius: 25, backgroundColor: colors.surface },
  pill: { minWidth: 76, height: 26, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  pillOn: { backgroundColor: colors.primary },
  pillOff: { backgroundColor: colors.surface, minWidth: 0 },
});

import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { API_ENABLED } from '@/api/config';
import { errorMessage } from '@/api/errors';
import { eventInvites, isRemote, syncInvites } from '@/api/ext/organizerEvents';
import { searchUsersRemote } from '@/api/sync';
import { AppText, Button, EmptyState, Header, Screen, useToast } from '@/components/ui';
import { USERS } from '@/data/mock';
import type { User } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { useOrganizerStore } from '@/store';
import { colors, fonts, radius } from '@/theme';

import { useBusy } from '../useBusy';

/** People an organizer can invite: everyone on Nest except organizers / promoters. */
const PEOPLE = USERS.filter((u) => u.role !== 'organizer' && u.kind !== 'promoter');

const PLACEHOLDER: User = { id: '', firstName: '', lastName: '', displayName: '', email: '', phone: '', avatar: '', bio: '', location: '', role: 'guest', posts: 0, followers: 0, following: 0, socials: {}, interests: [] };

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
  const toast = useToast();
  const draftId = useOrganizerStore((s) => s.draft.id);
  const [saving, run] = useBusy();

  // API mode: search Nest accounts on the server; already-invited guests come from GET /events/:id/invites.
  const [remoteRows, setRemoteRows] = useState<User[]>([]);
  const [known, setKnown] = useState<Record<string, User>>({});
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (!isRemote(draftId)) return;
    eventInvites(draftId)
      .then((list) => {
        const users = list.filter((i) => i.userId && i.status !== 'revoked');
        setInvited((cur) => [...new Set([...cur, ...users.map((i) => i.userId!)])]);
        setKnown((k) => {
          const next = { ...k };
          users.forEach((i) => {
            if (!next[i.userId!]) next[i.userId!] = { ...PLACEHOLDER, id: i.userId!, displayName: i.email ?? i.phone ?? 'Invited guest' };
          });
          return next;
        });
      })
      .catch(() => undefined);
  }, [draftId]);
  useEffect(() => {
    if (!API_ENABLED) return;
    const q = query.trim();
    if (q.length < 2) {
      setRemoteRows([]);
      return;
    }
    let alive = true;
    setSearching(true);
    const t = setTimeout(() => {
      searchUsersRemote(q)
        .then((users) => {
          if (!alive) return;
          const people = users.filter((u) => u.id !== 'me');
          setRemoteRows(people);
          setKnown((k) => ({ ...k, ...Object.fromEntries(people.map((u) => [u.id, u])) }));
        })
        .catch(() => alive && setRemoteRows([]))
        .finally(() => alive && setSearching(false));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query]);

  const rows = useMemo(() => {
    if (API_ENABLED) return query.trim().length >= 2 ? remoteRows : invited.map((id) => known[id]).filter((u): u is User => !!u);
    const q = query.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    if (!q) return PEOPLE;
    return PEOPLE.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (digits.length >= 3 && u.phone.replace(/\D/g, '').includes(digits)),
    );
  }, [query, remoteRows, invited, known]);

  const toggle = (id: string) => {
    haptic.selection();
    setInvited((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  };

  const done = async () => {
    setDraft({ invitedUserIds: invited });
    if (isRemote(draftId)) {
      try {
        await syncInvites(draftId);
      } catch (e) {
        haptic.error();
        toast(errorMessage(e), 'error');
        return;
      }
    }
    haptic.success();
    if (params.return === '1') router.back();
    else router.push('/organizer/create-event/attendance');
  };

  return (
    <Screen scroll keyboard footer={<Button title="Done" variant="white" loading={saving} onPress={() => run(done)} />}>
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

      {rows.length === 0 && !searching ? (
        API_ENABLED && query.trim().length < 2 ? (
          <EmptyState icon="people-outline" title="Find guests" message="Search Nest by name, phone or email to invite people." />
        ) : (
          <EmptyState icon="people-outline" title="No people found" message="Try a different name, phone or email." />
        )
      ) : null}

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

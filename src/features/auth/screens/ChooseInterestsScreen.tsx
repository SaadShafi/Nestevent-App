import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED, loadTaxonomy } from '@/api';
import { AppText, Button, Chip, Header, Icon, Screen, SearchBar, useToast } from '@/components/ui';
import { INTERESTS } from '@/data/mock';
import { haptic } from '@/lib/haptics';
import { useAuthStore } from '@/store';
import { colors } from '@/theme';

import { AddCustomChip } from '../components/AddCustomChip';

/** Case-insensitive de-dupe that keeps the first spelling. */
const uniq = (list: string[]) => list.filter((v, i) => list.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i);

export function ChooseInterestsScreen() {
  const router = useRouter();
  const toast = useToast();
  const completeInterests = useAuthStore((s) => s.completeInterests);
  const existing = useAuthStore((s) => s.user.interests);
  const organizer = useAuthStore((s) => s.role === 'organizer');
  const [selected, setSelected] = useState<string[]>(existing ?? []);
  // Custom tags typed on this screen (plus any saved earlier that aren't in the built-in list).
  const [custom, setCustom] = useState<string[]>(() => (existing ?? []).filter((t) => !INTERESTS.includes(t)));
  const [query, setQuery] = useState('');
  /**
   * E8: with the API the list comes from GET /taxonomy/interest. Chips show the label, the store and the
   * server keep the key (e.g. `food_and_drink`). Unknown values are rejected (INVALID_INTEREST), so custom
   * tags are only offered in the offline build.
   */
  const [taxonomy, setTaxonomy] = useState<{ key: string; label: string }[] | null>(null);
  useEffect(() => {
    if (!API_ENABLED) return;
    loadTaxonomy('interest')
      .then((list) => {
        setTaxonomy(list);
        // Older profiles may hold labels — convert them to keys so they stay selected.
        setSelected((cur) => cur.map((v) => list.find((t) => t.key === v || t.label.toLowerCase() === v.toLowerCase())?.key ?? v).filter((v) => list.some((t) => t.key === v)));
      })
      .catch(() => toast('Could not load interests', 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const labelOf = (v: string) => taxonomy?.find((t) => t.key === v)?.label ?? v;
  const allowCustom = !API_ENABLED;

  const all = taxonomy ? taxonomy.map((t) => t.key) : uniq([...INTERESTS, ...custom]);
  const q = query.trim().toLowerCase();
  const visible = q ? all.filter((t) => labelOf(t).toLowerCase().includes(q)) : all;

  const toggle = (tag: string) =>
    setSelected((cur) => (cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag]));

  const addCustom = (v: string) => {
    const match = all.find((t) => labelOf(t).toLowerCase() === v.toLowerCase());
    const tag = match ?? v;
    if (!match) setCustom((cur) => [...cur, tag]);
    setSelected((cur) => (cur.includes(tag) ? cur : [...cur, tag]));
    setQuery('');
  };

  const save = () => {
    if (selected.length === 0) {
      haptic.error();
      toast(organizer ? 'Pick at least one kind of event' : 'Pick at least one interest', 'error');
      return;
    }
    haptic.success();
    completeInterests(selected);
    router.push('/(auth)/profile-setup');
  };

  return (
    <Screen
      scroll
      keyboard
      edges={['top', 'bottom']}
      footer={
        <Button
          variant="white"
          title={selected.length ? `Save & Continue (${selected.length})` : 'Save & Continue'}
          onPress={save}
        />
      }>
      <Header />
      <AppText variant="display" style={styles.title}>
        {organizer ? 'What Do You\nHost?' : 'Choose\nInterests'}
      </AppText>
      <AppText secondary style={styles.subtitle}>
        {organizer
          ? 'Pick the kinds of events you host so the right guests find them.'
          : 'Interest tags personalize discovery'}
      </AppText>

      <SearchBar
        value={query}
        onChangeText={setQuery}
        placeholder={organizer ? 'Search event types' : 'Search interests'}
        containerStyle={styles.search}
      />
      <AppText variant="caption" secondary style={styles.count}>
        {selected.length ? (
          <>
            <AppText variant="captionMedium" color={colors.primary}>
              {selected.length}
            </AppText>{' '}
            selected
          </>
        ) : (
          'Select all that apply'
        )}
      </AppText>

      <View style={styles.wrap}>
        {visible.map((tag) => (
          <Chip key={tag} label={labelOf(tag)} selected={selected.includes(tag)} removable onPress={() => toggle(tag)} />
        ))}
        {!allowCustom ? null : q && !visible.length ? (
          <Chip
            label={`Add "${query.trim()}"`}
            onPress={() => addCustom(query.trim().replace(/\s+/g, ' '))}
            style={styles.addQuery}
            left={<Icon name="add" size={16} color={colors.primary} />}
          />
        ) : (
          <AddCustomChip
            label="Add your own"
            placeholder={organizer ? 'e.g. Silent Disco' : 'e.g. Salsa Nights'}
            onAdd={addCustom}
          />
        )}
      </View>
      {q && !visible.length ? (
        <AppText variant="caption" secondary style={styles.empty}>
          {allowCustom ? 'No matches. Tap above to add it as your own tag.' : 'No matches.'}
        </AppText>
      ) : null}
    </Screen>
  );
}

export default ChooseInterestsScreen;

const styles = StyleSheet.create({
  title: { marginTop: 8, marginBottom: 10, fontSize: 40, lineHeight: 46 },
  subtitle: { marginBottom: 20 },
  search: { marginBottom: 12 },
  count: { marginBottom: 14 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  empty: { marginTop: 12 },
  addQuery: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.primary, backgroundColor: 'transparent' },
});

import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { Icon, Input, useToast } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { geocodeAddress, type Coords } from '@/lib/location';
import { colors } from '@/theme';

type Props = { onPick: (label: string, coords: Coords) => void };

/**
 * API mode "Your location" city field: the typed place is geocoded on the device (expo-location) so the
 * server gets real coordinates for distance search, instead of a fixed list of demo cities.
 */
export function CitySearch({ onPick }: Props) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const place = text.trim();
    if (!place || busy) return;
    setBusy(true);
    const coords = await geocodeAddress(place);
    setBusy(false);
    if (!coords) {
      haptic.error();
      toast("Couldn't find that place. Try a city and country.", 'error');
      return;
    }
    haptic.success();
    setText('');
    onPick(place, coords);
  };

  return (
    <Input
      placeholder="Search a city"
      value={text}
      onChangeText={setText}
      returnKeyType="search"
      autoCorrect={false}
      onSubmitEditing={() => void submit()}
      containerStyle={styles.field}
      right={
        busy ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Pressable onPress={() => void submit()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Set this location">
            <Icon name="search-outline" size={20} color={colors.text} />
          </Pressable>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  field: { marginTop: 4 },
});

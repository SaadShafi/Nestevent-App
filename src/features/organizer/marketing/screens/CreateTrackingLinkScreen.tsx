import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage, isApiError } from '@/api';
import { createTrackingLinkRemote } from '@/api/ext/organizerBusiness';
import { AppText, Button, Header, Icon, Input, Screen, Select, useToast } from '@/components/ui';
import type { TrackingSource } from '@/data/types';
import { useMyEvents } from '@/features/organizer/hooks';
import { haptic } from '@/lib/haptics';
import { useEventsStore, useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { MarketingEventCard } from '../components/MarketingEventCard';
import { useCopyTrackingLink } from '../components/TrackingLinkActions';
import { CREATE_SOURCES, TRACKING_SOURCES } from '../components/TrackingSourceLogo';

/**
 * Create Tracking Link "For This Event": name + channel only. The event comes from `?eventId=`
 * (there is no event selector then) and every link opens that event's page.
 */
export function CreateTrackingLinkScreen() {
  const router = useRouter();
  const toast = useToast();
  const copy = useCopyTrackingLink();
  const params = useLocalSearchParams<{ eventId?: string }>();
  const fixedEvent = useEventsStore((s) => (params.eventId ? s.events.find((e) => e.id === params.eventId) : undefined));
  const events = useMyEvents();
  const eventOptions = useMemo(() => events.map((e) => ({ value: e.id, label: e.title })), [events]);
  const addTrackingLink = useOrganizerStore((s) => s.addTrackingLink);

  const [pickedEventId, setPickedEventId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [source, setSource] = useState<TrackingSource>('instagram');
  const [eventError, setEventError] = useState<string>();
  const [nameError, setNameError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const eventId = fixedEvent?.id ?? pickedEventId;

  const submit = () => {
    if (!eventId) {
      setEventError('Select an event');
      haptic.error();
      return;
    }
    if (API_ENABLED) {
      void createRemote(eventId);
      return;
    }
    const link = addTrackingLink({ name: name.trim() || TRACKING_SOURCES[source].label, source, eventId });
    haptic.success();
    toast('Tracking link created', 'success', { label: 'Copy', onPress: () => copy(link) });
    router.replace(`/organizer/marketing/tracking-links/${link.id}`);
  };

  const createRemote = async (evId: string) => {
    setSaving(true);
    try {
      const link = await createTrackingLinkRemote(evId, name.trim() || TRACKING_SOURCES[source].label, source);
      haptic.success();
      toast('Tracking link created', 'success', { label: 'Copy', onPress: () => copy(link) });
      router.replace(`/organizer/marketing/tracking-links/${link.id}`);
    } catch (e) {
      haptic.error();
      // Link names (campaign) are unique per event, case-insensitive.
      if (isApiError(e) && e.status === 409) setNameError('A link with this name already exists for this event');
      else toast(errorMessage(e, 'Could not create the tracking link'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen scroll keyboard footer={<Button title="Create Tracking Link" variant="white" loading={saving} onPress={submit} />}>
      <Header title="Create Tracking Link" />
      <AppText variant="caption" secondary center style={styles.subtitle}>
        For This Event
      </AppText>

      {fixedEvent ? (
        <MarketingEventCard event={fixedEvent} style={styles.block} />
      ) : (
        <Select
          outlined
          label="Event"
          placeholder="Select event"
          options={eventOptions}
          value={pickedEventId}
          onChange={(v) => {
            setPickedEventId(v);
            setEventError(undefined);
          }}
          error={eventError}
        />
      )}

      <Input
        label="Link Name"
        placeholder="E.g Instagram Story, TikTok Promo"
        value={name}
        onChangeText={(t) => {
          setName(t);
          setNameError(undefined);
        }}
        error={nameError}
        maxLength={40}
        returnKeyType="done"
      />

      <AppText variant="label" style={styles.label}>
        Source/Destination
      </AppText>
      <View style={styles.grid}>
        {CREATE_SOURCES.map((s) => {
          const active = s === source;
          const meta = TRACKING_SOURCES[s];
          return (
            <Pressable
              key={s}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              onPress={() => {
                haptic.selection();
                setSource(s);
              }}
              style={({ pressed }) => [styles.tile, active && styles.tileActive, pressed && styles.pressed]}>
              <Icon name={meta.icon} size={24} color={active ? colors.primary : colors.text} />
              <AppText variant="caption" numberOfLines={1} color={active ? colors.primary : colors.text}>
                {meta.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.info}>
        <Icon name="link-outline" size={20} color={colors.textMuted} />
        <AppText variant="caption" muted style={styles.flex}>
          This tracking link is for external promotions. Share this link on your social media, ads, or other channels to track
          performance. It opens your event page.
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  subtitle: { marginTop: -14, marginBottom: 16 },
  block: { marginBottom: 20 },
  label: { marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10, marginBottom: 20 },
  tile: {
    width: '31.5%',
    aspectRatio: 1.3,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 6,
  },
  tileActive: { borderColor: colors.primary },
  info: {
    flexDirection: 'row',
    gap: 10,
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    alignItems: 'flex-start',
  },
});

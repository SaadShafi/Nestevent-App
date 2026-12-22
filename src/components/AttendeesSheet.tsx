import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { API_ENABLED, eventsApi } from '@/api';
import { AppText, Avatar, BottomSheet, EmptyState } from '@/components/ui';
import { USERS } from '@/data/mock';
import type { EventItem, User } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

const REACTIONS = ['👋', '❤️', '🥳', '👍'];

type Props = { event: EventItem | null; visible: boolean; onClose: () => void; onReact?: (userId: string, emoji: string) => void };

/**
 * "Attendees" bottom sheet from the Figma: a two-column grid of attendee cards (avatar, name,
 * quick-reaction emojis). Opened from the "50 + Guests" row on the event pages.
 */
type Attendee = Pick<User, 'id' | 'displayName' | 'avatar'>;
type RemoteState = { eventId: string; attendees: Attendee[]; hidden: boolean; loading: boolean; error: boolean };

/** API mode: GET /events/:id/attendees (first 50). Hidden by the host → `{count, visible:false}`. */
function useRemoteAttendees(eventId: string | undefined, visible: boolean) {
  const [state, setState] = useState<RemoteState | null>(null);
  useEffect(() => {
    if (!API_ENABLED || !eventId || !visible) return;
    let live = true;
    setState((s) => (s?.eventId === eventId ? { ...s, loading: true, error: false } : { eventId, attendees: [], hidden: false, loading: true, error: false }));
    eventsApi
      .attendees(eventId, { page: 1, limit: 50 })
      .then((r) => {
        if (!live) return;
        if (Array.isArray(r.data)) {
          const attendees = r.data.map((a) => ({ id: a.id, displayName: a.name, avatar: a.avatar ?? '' }));
          setState({ eventId, attendees, hidden: false, loading: false, error: false });
        } else setState({ eventId, attendees: [], hidden: true, loading: false, error: false });
      })
      .catch(() => live && setState((s) => ({ eventId, attendees: s?.attendees ?? [], hidden: false, loading: false, error: true })));
    return () => {
      live = false;
    };
  }, [eventId, visible]);
  return state?.eventId === eventId ? state : null;
}

export function AttendeesSheet({ event, visible, onClose, onReact }: Props) {
  const router = useRouter();
  const remote = useRemoteAttendees(event?.id, visible);
  const attendees: Attendee[] = !event ? [] : API_ENABLED ? (remote?.attendees ?? []) : USERS.filter((u) => u.kind !== 'promoter').slice(0, 8);
  const hidden = API_ENABLED ? !!remote?.hidden : event?.showAttendeesPublic === false && attendees.length === 0;
  const loading = API_ENABLED && (!remote || remote.loading) && attendees.length === 0;

  return (
    <BottomSheet visible={visible} onClose={onClose} scroll closeButton={false}>
      {loading ? (
        <ActivityIndicator style={styles.loading} />
      ) : !event || hidden ? (
        <EmptyState icon="people-outline" title="Attendee list is private" message="The organizer has hidden who's going." />
      ) : attendees.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title={remote?.error ? "Couldn't load attendees" : 'No attendees yet'}
          message={remote?.error ? 'Check your connection and try again.' : 'Be the first to get a ticket.'}
        />
      ) : (
        <View style={styles.grid}>
          {attendees.map((u) => (
            <Pressable
              key={u.id}
              onPress={() => {
                haptic.light();
                onClose();
                setTimeout(() => router.push(`/user/${u.id}`), 200);
              }}
              style={({ pressed }) => [styles.card, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`View ${u.displayName}`}>
              <Avatar uri={u.avatar} size={92} />
              <AppText variant="captionMedium" center numberOfLines={1} style={styles.name}>
                {u.displayName}
              </AppText>
              <View style={styles.reactions}>
                {REACTIONS.map((e) => (
                  <Pressable
                    key={e}
                    hitSlop={4}
                    onPress={() => {
                      haptic.selection();
                      onReact?.(u.id, e);
                    }}
                    accessibilityLabel={`React ${e} to ${u.displayName}`}>
                    <AppText style={styles.emoji}>{e}</AppText>
                  </Pressable>
                ))}
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, paddingBottom: 8 },
  card: {
    width: '47%',
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 8,
  },
  pressed: { opacity: 0.85 },
  loading: { paddingVertical: 32 },
  name: { paddingHorizontal: 8 },
  reactions: { flexDirection: 'row', gap: 8 },
  emoji: { fontSize: 22, lineHeight: 26 },
});

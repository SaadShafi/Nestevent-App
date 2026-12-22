import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { EventCard } from '@/components/EventCard';
import { AppText, EmptyState } from '@/components/ui';
import type { EventItem } from '@/data/types';
import { useUserEvents } from '@/features/social/api';
import { colors } from '@/theme';

/** Upcoming events (soonest first), then a dimmed "Past" list. */
export function JoinedEventsList({ upcoming, past, name }: { upcoming: EventItem[]; past: EventItem[]; name: string }) {
  if (!upcoming.length && !past.length) {
    return <EmptyState icon="calendar-outline" title="No joined events" message={`${name} isn't attending any events yet.`} />;
  }
  return (
    <>
      {upcoming.map((e) => (
        <EventCard key={e.id} event={e} />
      ))}
      {past.length ? (
        <>
          <AppText variant="h3" style={[styles.pastTitle, !upcoming.length && styles.pastTitleFirst]}>
            Past
          </AppText>
          {past.map((e) => (
            <EventCard key={e.id} event={e} height={400} style={styles.pastCard} />
          ))}
        </>
      ) : null}
    </>
  );
}

/** API mode (S5): GET /users/:id/events for both scopes, with the private-attendance answers as empty states. */
export function RemoteJoinedEvents({ userId, name }: { userId: string; name: string }) {
  const upcoming = useUserEvents(userId, 'upcoming');
  const past = useUserEvents(userId, 'past');
  const code = upcoming.errorCode ?? past.errorCode;

  if (code === 'ATTENDANCE_HIDDEN' || code === 'PRIVATE_ACCOUNT') {
    return (
      <EmptyState
        icon="lock-closed-outline"
        title={code === 'PRIVATE_ACCOUNT' ? 'This account is private' : 'Events are private'}
        message={code === 'PRIVATE_ACCOUNT' ? `Follow ${name} to see the events they attend.` : `${name} keeps the events they attend private.`}
      />
    );
  }
  const loading = upcoming.loading || past.loading;
  if (!upcoming.data.length && !past.data.length) {
    if (loading) return <ActivityIndicator color={colors.primary} style={styles.spinner} />;
    const error = upcoming.error ?? past.error;
    if (error) {
      return (
        <View>
          <EmptyState icon="cloud-offline-outline" title="Couldn't load events" message={error} />
          <AppText
            variant="label"
            color={colors.primary}
            center
            onPress={() => {
              void upcoming.refresh();
              void past.refresh();
            }}>
            Try again
          </AppText>
        </View>
      );
    }
  }
  const more = upcoming.hasMore ? upcoming : past.hasMore ? past : null;
  return (
    <>
      <JoinedEventsList upcoming={upcoming.data} past={past.data} name={name} />
      {more && (upcoming.data.length || past.data.length) ? (
        <Pressable onPress={() => void more.loadMore()} disabled={loading} style={styles.more} accessibilityRole="button">
          {loading ? <ActivityIndicator color={colors.textSecondary} /> : <AppText variant="captionMedium">Load more</AppText>}
        </Pressable>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  pastTitle: { marginTop: 8, marginBottom: 12 },
  pastTitleFirst: { marginTop: 0 },
  pastCard: { opacity: 0.7 },
  spinner: { marginTop: 32 },
  more: { alignItems: 'center', paddingVertical: 16 },
});

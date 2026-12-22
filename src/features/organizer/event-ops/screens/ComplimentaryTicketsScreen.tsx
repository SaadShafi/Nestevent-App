import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED } from '@/api/config';
import { errorMessage } from '@/api/errors';
import { isRemote, loadHostEvent, sendComplimentaryRemote } from '@/api/ext/organizerEvents';
import { hostOrdersApi } from '@/api/services/orders';
import { searchUsersRemote } from '@/api/sync';
import { AppText, Avatar, Button, EmptyState, Header, Screen, SearchBar, useToast } from '@/components/ui';
import { USERS } from '@/data/mock';
import type { User } from '@/data/types';
import { useEvent } from '@/hooks/useEvent';
import { haptic } from '@/lib/haptics';
import { useTicketsStore } from '@/store';
import { colors, radius } from '@/theme';

import { ChooseTicketTypeSheet } from '../../shared/ChooseTicketTypeSheet';

const GUESTS = USERS.filter((u) => u.id.startsWith('u_f'));

/** Send Complimentary Tickets — pick a guest, choose a ticket type + quantity, send for free. */
export function ComplimentaryTicketsScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const soldTickets = useTicketsStore((s) => s.soldTickets);
  const sendComplimentary = useTicketsStore((s) => s.sendComplimentary);
  const [query, setQuery] = useState('');
  const [recipient, setRecipient] = useState<User | null>(null);

  // Mock mode only: API mode never reads the local sold-ticket pool (see `serverSentIds`).
  const sentTo = useMemo(
    () => (API_ENABLED ? new Set<string>() : new Set(soldTickets.filter((t) => t.eventId === id && t.complimentary).map((t) => t.holderName))),
    [soldTickets, id],
  );

  // API mode: recipients are Nest accounts found with GET /users/search; sends go to POST /events/:id/complimentary.
  const [remoteGuests, setRemoteGuests] = useState<User[]>([]);
  const [searching, setSearching] = useState(false);
  const [sentIds, setSentIds] = useState<string[]>([]);
  useEffect(() => {
    if (isRemote(id)) loadHostEvent(id).catch(() => undefined);
  }, [id]);
  // API mode: guests who already received complimentary tickets for this event
  // (GET /organizations/:orgId/orders?eventId=&source=complimentary — the order's userId is the recipient).
  const [serverSentIds, setServerSentIds] = useState<Set<string>>(() => new Set());
  const orgId = event?.organizationId;
  useEffect(() => {
    if (!isRemote(id) || !orgId) return;
    let alive = true;
    hostOrdersApi
      .list(orgId, { eventId: id, source: 'complimentary', limit: 100 })
      .then((r) => alive && setServerSentIds(new Set(r.data.flatMap((o) => [o.userId, o.buyer?.id].filter((v): v is string => !!v)))))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [id, orgId]);
  useEffect(() => {
    if (!API_ENABLED) return;
    const q = query.trim();
    if (q.length < 2) {
      setRemoteGuests([]);
      return;
    }
    let alive = true;
    setSearching(true);
    const t = setTimeout(() => {
      searchUsersRemote(q)
        .then((users) => alive && setRemoteGuests(users.filter((u) => u.id !== 'me')))
        .catch(() => alive && setRemoteGuests([]))
        .finally(() => alive && setSearching(false));
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query]);

  const guests = useMemo(() => {
    if (API_ENABLED) return remoteGuests;
    const q = query.trim().toLowerCase();
    if (!q) return GUESTS;
    return GUESTS.filter((u) => [u.displayName, u.phone, u.email].some((v) => v.toLowerCase().includes(q)));
  }, [query, remoteGuests]);

  const ticketTypes = useMemo(() => (event?.ticketTypes ?? []).filter((t) => t.enabled || t.isGuestList), [event]);

  return (
    <Screen scroll keyboard>
      <Header title="Complimentary Tickets" />
      <SearchBar placeholder="Search by Name, Phone, Email" value={query} onChangeText={setQuery} containerStyle={styles.search} />

      {guests.length === 0 && API_ENABLED && query.trim().length < 2 ? (
        <EmptyState icon="people-outline" title="Find a guest" message="Search Nest by name, phone number or email." />
      ) : guests.length === 0 && !searching ? (
        <EmptyState icon="people-outline" title="No guests found" message="Try a different name, phone number or email." />
      ) : (
        guests.map((u) => {
          const sent = API_ENABLED ? sentIds.includes(u.id) || serverSentIds.has(u.id) : sentTo.has(u.displayName);
          return (
            <View key={u.id} style={styles.row}>
              <Avatar uri={u.avatar} size={48} />
              <View style={styles.flex}>
                <AppText variant="title" numberOfLines={1}>
                  {u.displayName}
                </AppText>
                <AppText variant="caption" secondary>
                  {u.phone}
                </AppText>
              </View>
              <Button
                title={sent ? 'Sent' : 'Send Ticket'}
                variant={sent ? 'surface' : 'white'}
                size="sm"
                fullWidth={false}
                disabled={sent}
                onPress={() => {
                  if (!ticketTypes.length) {
                    haptic.error();
                    toast('Add a ticket type to this event first', 'error');
                    return;
                  }
                  setRecipient(u);
                }}
              />
            </View>
          );
        })
      )}

      <ChooseTicketTypeSheet
        visible={!!recipient}
        onClose={() => setRecipient(null)}
        ticketTypes={ticketTypes}
        onSend={(tt, qty) => {
          if (!recipient || !event) return;
          if (API_ENABLED) {
            const to = recipient;
            setRecipient(null);
            sendComplimentaryRemote(event.id, { ticketTypeId: tt.id, qty, userId: to.id })
              .then(() => {
                haptic.success();
                setSentIds((ids) => [...ids, to.id]);
                router.push(`/organizer/event/${event.id}/ticket-sent`);
              })
              .catch((e) => {
                haptic.error();
                toast(errorMessage(e), 'error');
              });
            return;
          }
          sendComplimentary({
            eventId: event.id,
            ticketTypeId: tt.id,
            ticketTypeName: tt.name,
            qty,
            recipientName: recipient.displayName,
            recipientAvatar: recipient.avatar,
          });
          haptic.success();
          setRecipient(null);
          router.push(`/organizer/event/${event.id}/ticket-sent`);
        }}
      />
    </Screen>
  );
}

export default ComplimentaryTicketsScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  search: { marginBottom: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 12,
    marginBottom: 10,
  },
});

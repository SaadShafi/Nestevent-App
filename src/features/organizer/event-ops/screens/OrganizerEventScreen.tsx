import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import {
  cancelEventRemote,
  cancellationMessage,
  cancellationPreview,
  cannotDelete,
  deleteEventRemote,
  isRemote,
  loadHostEvent,
  patchEventRemote,
  publishErrorMessage,
  publishRemote,
  unpublishRemote,
  type CancellationPreview,
} from '@/api/ext/organizerEvents';
import { AppText, Button, ConfirmDialog, EmptyState, Header, Icon, IconButton, ListRow, Screen, useToast, type IoniconName } from '@/components/ui';
import type { TicketType } from '@/data/types';
import { useEvent, useOrganization } from '@/hooks/useEvent';
import { formatEventDate } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { shareContent } from '@/lib/share';
import { useEventsStore } from '@/store';
import { colors } from '@/theme';

import { AddTicketTypeSheet } from '../../shared/AddTicketTypeSheet';
import { EventOverview, GLASS } from '../components/EventOverview';

type Action = { title: string; subtitle: string; icon: IoniconName; path: (id: string) => string };

// Order follows the Figma Organizer "View Event" list; the extra operations come after it.
const ACTIONS: Action[] = [
  { title: 'View Analytics', subtitle: 'Revenue, Tickets Sold, Page Visits', icon: 'stats-chart-outline', path: (id) => `/organizer/analytics/${id}` },
  { title: 'Tracking Links', subtitle: 'Track clicks, sales & revenue', icon: 'link-outline', path: (id) => `/organizer/marketing/tracking-links?eventId=${id}` },
  { title: 'Promo Code', subtitle: 'Manage discounts and performance', icon: 'pricetag-outline', path: (id) => `/organizer/marketing/promo-codes?eventId=${id}` },
  { title: 'Custom Checkout Fees', subtitle: 'Hosts can add checkout fees', icon: 'receipt-outline', path: (id) => `/organizer/event/${id}/custom-fees` },
  { title: 'Checkout Questions', subtitle: 'Let hosts collect info via custom forms', icon: 'help-circle-outline', path: (id) => `/organizer/event/${id}/checkout-questions` },
  { title: 'Confirmation Message', subtitle: 'Set a custom message', icon: 'chatbubble-ellipses-outline', path: (id) => `/organizer/event/${id}/confirmation` },
  { title: 'Door Sales (In-Person)', subtitle: 'Sell tickets at the venue', icon: 'storefront-outline', path: (id) => `/organizer/event/${id}/door-sales` },
  { title: 'Ticket Types', subtitle: 'Groups, edit, duplicate and reorder tickets', icon: 'ticket-outline', path: (id) => `/organizer/event/${id}/ticket-types` },
  { title: 'Scan Tickets', subtitle: 'Check in attendees at the door', icon: 'scan-outline', path: (id) => `/organizer/event/${id}/scan` },
  { title: 'Orders', subtitle: 'View ticket orders', icon: 'receipt-outline', path: (id) => `/organizer/event/${id}/orders` },
  { title: 'Refund Requests', subtitle: 'Approve or decline', icon: 'cash-outline', path: (id) => `/organizer/event/${id}/refunds` },
  { title: 'Send Complimentary Tickets', subtitle: 'Invite guests for free', icon: 'gift-outline', path: (id) => `/organizer/event/${id}/complimentary` },
];

/** Organizer "View Event" — guest details layout + edit/delete and the event operations menu. */
export function OrganizerEventScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const org = useOrganization(event?.organizationId);
  const upsertEvent = useEventsStore((s) => s.upsertEvent);
  const deleteEvent = useEventsStore((s) => s.deleteEvent);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const setEventStatus = useEventsStore((s) => s.setEventStatus);
  const [addTicketOpen, setAddTicketOpen] = useState(false);
  const remote = isRemote(id);
  const [loading, setLoading] = useState(remote && !event);
  const [busy, setBusy] = useState<null | 'publish' | 'delete' | 'unpublish'>(null);
  // API mode: an event with sales can't be deleted — it is cancelled (preview first, then confirm:true).
  const [cancelPreview, setCancelPreview] = useState<CancellationPreview | null | undefined>(undefined);
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);

  useEffect(() => {
    if (!isRemote(id)) return;
    let alive = true;
    loadHostEvent(id)
      .catch((e) => alive && toast(publishErrorMessage(e), 'error'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!event && loading) {
    return (
      <Screen>
        <Header title="View Event" />
        <ActivityIndicator color={colors.primary} style={styles.loader} />
      </Screen>
    );
  }

  if (!event) {
    return (
      <Screen>
        <Header title="View Event" />
        <EmptyState icon="alert-circle-outline" title="Event not found" message="This event may have been deleted." />
      </Screen>
    );
  }

  const edit = () => router.push(`/organizer/event/${event.id}/edit`);
  const share = () => {
    haptic.light();
    shareContent({
      title: event.title,
      message: `${event.title} · ${formatEventDate(event.startDate)} · ${event.venueName || event.city}. Get your tickets on Nest!`,
      url: `https://nest.app/e/${event.id.replace('ev_', '')}`,
    });
  };
  const editTicket = (tt: TicketType) =>
    router.push({ pathname: '/organizer/create-event/ticket-type', params: { id: tt.id, eventId: event.id } });

  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(organizer)/(tabs)/events');
  };

  const askCancel = async () => {
    setBusy('delete');
    try {
      setCancelPreview(await cancellationPreview(event.id));
    } catch {
      setCancelPreview(null);
    } finally {
      setBusy(null);
    }
  };

  const removeRemote = async () => {
    // Only drafts can be deleted; published / in-review events are cancelled instead.
    if (event.status !== 'draft' || event.inReview) return askCancel();
    setBusy('delete');
    try {
      await deleteEventRemote(event.id);
      haptic.medium();
      deleteEvent(event.id);
      toast('Event deleted', 'success');
      leave();
    } catch (e) {
      if (cannotDelete(e)) {
        toast('This event has orders — cancel it instead', 'error');
        setBusy(null);
        return askCancel();
      }
      toast(publishErrorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const cancelRemote = async () => {
    setBusy('delete');
    try {
      await cancelEventRemote(event.id);
      haptic.medium();
      // Cancelled events leave every listing (guest catalog and My Events tabs).
      deleteEvent(event.id);
      toast('Event cancelled — paid orders are being refunded', 'success');
      leave();
    } catch (e) {
      toast(publishErrorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const unpublish = async () => {
    setBusy('unpublish');
    try {
      await unpublishRemote(event.id);
      toast(event.inReview ? 'Submission withdrawn' : 'Event moved back to drafts', 'success');
    } catch (e) {
      toast(publishErrorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const publish = async () => {
    setBusy('publish');
    try {
      const res = await publishRemote(event.id, 'event');
      haptic.success();
      toast(res.inReview ? 'Submitted — your event is in review' : 'Event published', 'success');
    } catch (e) {
      haptic.error();
      toast(publishErrorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const toggleAttendees = (v: boolean) => {
    upsertEvent({ ...event, showAttendeesPublic: v });
    if (remote)
      patchEventRemote(event.id, { showAttendeesPublic: v }).catch((e) => {
        toast(publishErrorMessage(e), 'error');
        const cur = useEventsStore.getState().events.find((x) => x.id === event.id);
        if (cur) upsertEvent({ ...cur, showAttendeesPublic: !v });
      });
  };

  const remove = () => {
    if (remote) {
      void removeRemote();
      return;
    }
    haptic.medium();
    deleteEvent(event.id);
    toast('Event deleted', 'success');
    if (router.canGoBack()) router.back();
    else router.replace('/(organizer)/(tabs)/events');
  };

  return (
    <>
      <EventOverview
        event={event}
        org={org}
        headerTitle="View Event"
        headerRight={
          // The header's right slot is 88pt wide: two 40pt buttons fit, a third would overlap the title.
          // Delete lives in the footer.
          <>
            <IconButton name="share-social-outline" size={40} backgroundColor={GLASS} onPress={share} accessibilityLabel="Share event" />
            <IconButton name="create-outline" size={40} backgroundColor={GLASS} onPress={edit} accessibilityLabel="Edit event" />
          </>
        }
        onToggleAttendees={toggleAttendees}
        onEditTicket={editTicket}
        footer={
          <View style={styles.footerCol}>
            {event.status === 'draft' && event.inReview ? (
              <Button title="In review" disabled onPress={() => undefined} />
            ) : event.status === 'draft' ? (
              <Button title="Publish event" loading={busy === 'publish'} onPress={() => setConfirmPublish(true)} />
            ) : remote && event.status === 'live' ? (
              <Button title="Unpublish" variant="surface" loading={busy === 'unpublish'} onPress={() => setConfirmUnpublish(true)} />
            ) : null}
            <View style={styles.footer}>
              <Button
                title={remote && (event.status !== 'draft' || event.inReview) ? 'Cancel event' : 'Delete'}
                variant="danger"
                style={styles.flex}
                loading={busy === 'delete'}
                onPress={() => (remote && (event.status !== 'draft' || event.inReview) ? void askCancel() : setConfirmDelete(true))}
              />
              <Button title="Edit" variant="white" style={styles.flex} onPress={edit} />
            </View>
          </View>
        }>
        <Button
          title="Add ticket type"
          variant="outlinePrimary"
          left={<Icon name="add" size={18} color={colors.primary} />}
          onPress={() => setAddTicketOpen(true)}
          style={styles.addTicket}
        />
        <AppText variant="h3" style={styles.sectionTitle}>
          Manage
        </AppText>
        {ACTIONS.map((a) => (
          <ListRow key={a.title} title={a.title} subtitle={a.subtitle} icon={a.icon} chevron onPress={() => router.push(a.path(event.id))} />
        ))}
      </EventOverview>

      <AddTicketTypeSheet
        visible={addTicketOpen}
        onClose={() => setAddTicketOpen(false)}
        onPick={(preset) => router.push({ pathname: '/organizer/create-event/ticket-type', params: { preset, eventId: event.id } })}
      />

      <ConfirmDialog
        visible={confirmPublish}
        onClose={() => setConfirmPublish(false)}
        title="Publish event?"
        message={`"${event.title}" will go live and guests can find it.`}
        icon={<Icon name="rocket-outline" size={34} color={colors.primary} />}
        confirmLabel="Publish"
        onConfirm={() => {
          if (event.attendance === 'ticketed' && !event.ticketTypes.some((t) => t.enabled)) {
            haptic.error();
            toast('Add at least one ticket type before publishing', 'error');
            return;
          }
          if (remote) {
            void publish();
            return;
          }
          haptic.success();
          setEventStatus(event.id, 'live');
          toast('Event published', 'success');
        }}
      />

      <ConfirmDialog
        visible={cancelPreview !== undefined}
        onClose={() => setCancelPreview(undefined)}
        title="Cancel event?"
        message={cancellationMessage(event.title, cancelPreview ?? null)}
        icon={<Icon name="close-circle-outline" size={34} color={colors.danger} />}
        confirmLabel="Cancel event"
        cancelLabel="Keep event"
        confirmVariant="danger"
        onConfirm={() => void cancelRemote()}
      />

      <ConfirmDialog
        visible={confirmUnpublish}
        onClose={() => setConfirmUnpublish(false)}
        title="Unpublish event?"
        message={`"${event.title}" goes back to drafts and guests can no longer find it. Events with sales or RSVPs can't be unpublished.`}
        confirmLabel="Unpublish"
        onConfirm={() => void unpublish()}
      />

      <ConfirmDialog
        visible={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete event?"
        message={`"${event.title}" and its ticket types will be permanently removed.`}
        icon={<Icon name="trash-outline" size={34} color={colors.danger} />}
        confirmLabel="Delete"
        confirmVariant="danger"
        onConfirm={remove}
      />
    </>
  );
}

export default OrganizerEventScreen;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  footer: { flexDirection: 'row', gap: 12 },
  footerCol: { gap: 12 },
  sectionTitle: { marginTop: 12, marginBottom: 10 },
  addTicket: { marginTop: 4, marginBottom: 8 },
  loader: { marginTop: 40 },
});

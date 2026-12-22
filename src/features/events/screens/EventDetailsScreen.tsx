import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { API_ENABLED, errorMessage, eventAccessFor, eventAccessToken, hydrateMyTickets, isApiError, ordersApi, refreshEvent, trackingRefFor, unlockEventRemote } from '@/api';
import { EventMap } from '@/components/EventMap';
import { WAVE_H, WaveEdge } from '@/components/WaveEdge';
import { AttendeesSheet } from '@/components/AttendeesSheet';
import { AppText, AvatarStack, Button, ConfirmDialog, EmptyState, Header, Icon, IconButton, Screen, useToast } from '@/components/ui';
import { useEvent, useOrganization } from '@/hooks/useEvent';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { formatCurrency, formatDateRange, formatTime } from '@/lib/format';
import { isEventPast } from '@/lib/eventStatus';
import { haptic } from '@/lib/haptics';
import { useCartStore, useReviewsStore, useTicketsStore } from '@/store';
import { colors, layout, radius } from '@/theme';
import { isPubliclyPurchasable, lowestTicketPrice } from '@/lib/tickets';

import { isSoldOut } from '@/features/checkout/ticketRules';
import { myOrderIdForEvent, refundState } from '@/features/tickets/refund';
import { ReportSheet, type ReportSubject } from '@/features/social/components/ReportSheet';

import { ConfirmRsvpSheet } from '../components/ConfirmRsvpSheet';
import { InfoRow } from '../components/InfoRow';
import { OrganizerRow } from '../components/OrganizerRow';
import { PasswordGate } from '../components/PasswordGate';
import { useWaitlist } from '../useWaitlist';
import { addEventToCalendar, eventUrl, shareEvent } from '../utils';

const GLASS = 'rgba(0,0,0,0.45)';
/**
 * Figma View Event (alpha feedback): the flyer is nearly full-width (16pt side margins), square-ish, and sits
 * vertically centered in the band between the overlay header and the wave instead of hugging the top.
 */
const FLYER_MARGIN = 16;
const FLYER_ASPECT = 0.85;
/** Overlay header row height (back button + title). */
const HEADER_H = 56;
const FLYER_GAP = 20;
/** Collapsed description length before the inline "Read More.." link. */
const DESC_PREVIEW = 135;

export function EventDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const toast = useToast();
  const requireAuth = useRequireAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const event = useEvent(id);
  const org = useOrganization(event?.organizationId);
  const ownsTicket = useTicketsStore((s) => s.myTickets.some((t) => t.eventId === id));
  const myTicketOrderId = useTicketsStore((s) => myOrderIdForEvent(s.myTickets, id ?? ''));
  const localRsvp = useTicketsStore((s) => (id ? s.rsvps[id] : undefined));
  // E3 (API mode): the event's `viewer` state counts too, before my tickets / orders have loaded.
  const hasTicket = ownsTicket || !!event?.viewer?.hasTicket;
  const myOrderId = myTicketOrderId ?? event?.viewer?.rsvpOrderId ?? undefined;
  const myOrder = useTicketsStore((s) => s.orders.find((o) => o.id === myOrderId));
  const myRsvp = !!localRsvp || !!event?.viewer?.rsvpOrderId;
  const unlocked = useTicketsStore((s) => !!id && s.unlockedEvents.includes(id));
  const rsvp = useTicketsStore((s) => s.rsvp);
  const cancelRsvp = useTicketsStore((s) => s.cancelRsvp);
  const unlockEvent = useTicketsStore((s) => s.unlockEvent);
  const hasReviewed = useReviewsStore((s) => s.reviews.some((r) => r.eventId === id && r.authorId === 'me'));
  const setCartEvent = useCartStore((s) => s.setEvent);

  const [expanded, setExpanded] = useState(false);
  const [showMap, setShowMap] = useState(true);
  const [rsvpOpen, setRsvpOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [attendeesOpen, setAttendeesOpen] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);
  // R4: report this event (POST /reports targetType=event; mock: kept locally).
  const [reportFor, setReportFor] = useState<ReportSubject | null>(null);
  // API mode: my waitlist entry (sold-out / full events). Not fetched for ticket holders.
  const waitlist = useWaitlist(id, !hasTicket);

  // API mode: pull the full event (ticket types, fees, questions, viewer state) every time the page opens.
  useEffect(() => {
    if (API_ENABLED && id) void refreshEvent(id).catch(() => undefined);
  }, [id]);

  const lowestPrice = useMemo(() => {
    if (!event) return 0;
    return event.ticketTypes.some(isPubliclyPurchasable) ? lowestTicketPrice(event.ticketTypes) : event.priceFrom;
  }, [event]);

  if (!event) {
    return (
      <Screen>
        <Header title="Ticket Details" />
        <EmptyState icon="alert-circle-outline" title="Event not found" message="This event may have been removed." />
      </Screen>
    );
  }

  // E5: `shareUrl` is null when the server has no public web origin — no Share then.
  const shareUrl = API_ENABLED ? event.shareUrl : eventUrl(event.id);
  const onShare = () => shareEvent(event, shareUrl);

  const onCalendar = async () => {
    const res = await addEventToCalendar(event);
    if (res.ok) {
      haptic.success();
      toast('Added to your calendar', 'success');
    } else {
      haptic.error();
      toast(res.reason, 'error');
    }
  };

  const onBuy = () =>
    requireAuth(() => {
      haptic.medium();
      if (event.attendance === 'rsvp') {
        setRsvpOpen(true);
        return;
      }
      setCartEvent(event.id);
      router.push(`/event/${event.id}/tickets`);
    });

  const confirmRsvp = async (entry: { email: string; phone: string; marketingOptIn: boolean }) => {
    if (API_ENABLED) {
      try {
        await ordersApi.rsvp(event.id, { email: entry.email || undefined, phone: entry.phone || undefined, marketingConsent: entry.marketingOptIn }, eventAccessFor(event.id), trackingRefFor(event.id));
        void hydrateMyTickets().catch(() => undefined);
      } catch (e) {
        haptic.error();
        toast(errorMessage(e, 'Could not RSVP'), 'error');
        return;
      }
    }
    rsvp(event.id, entry);
    haptic.success();
    setRsvpOpen(false);
    // Let the sheet's modal finish dismissing before pushing the success screen.
    setTimeout(() => router.push(`/event/${event.id}/rsvp-confirmed`), 280);
  };

  const isRsvp = event.attendance === 'rsvp';
  // Guest list spots: capacity minus RSVPs already taken (the user's own RSVP counts too).
  // E1 (API mode): the server's `guestList.remaining` (0 = Full) wins when present.
  const capacity = event.guestList.capacity;
  const remaining = API_ENABLED ? event.guestListRemaining : null;
  const spotsLeft = remaining ?? Math.max(0, capacity - (event.rsvpCount ?? 0) - (myRsvp ? 1 : 0));
  const full = remaining != null ? remaining === 0 : spotsLeft === 0;
  const refund = refundState(myOrder);
  // API mode: the password never reaches the app — the server unlock token is what grants access.
  const locked = API_ENABLED
    ? event.visibility === 'password' && !eventAccessToken(event.id) && !hasTicket
    : event.visibility === 'password' && !!event.password && !unlocked && !hasTicket;
  const past = isEventPast(event);

  // GST-06 (API mode): sold out / full → join the waitlist; a held place shows its deadline and Decline.
  const sellable = event.ticketTypes.filter(isPubliclyPurchasable);
  const soldOut = isRsvp ? !myRsvp && full && (remaining != null || capacity > 0) : sellable.length > 0 && sellable.every(isSoldOut);
  // K3: the host can turn the waitlist off (409 WAITLIST_DISABLED) — then sold out / full has no Join button.
  const canJoinWaitlist = event.waitlistEnabled !== false;
  const wl = waitlist.entry;
  const runWaitlist = async (fn: () => Promise<string | undefined>, ok: string) => {
    haptic.medium();
    const err = await fn();
    if (err) {
      haptic.error();
      toast(err, 'error');
    } else {
      haptic.success();
      toast(ok, 'success');
    }
  };
  const waitlistFooter =
    !waitlist.active || waitlist.loading || hasTicket || myRsvp ? null : wl?.status === 'offered' ? (
      <View style={styles.footerRow}>
        <View style={styles.flex}>
          <AppText variant="caption" secondary>
            A place is held for you
          </AppText>
          <AppText variant="title" numberOfLines={1}>
            {wl.offerExpiresAt ? `Until ${formatDateRange(wl.offerExpiresAt, wl.offerExpiresAt)} · ${formatTime(wl.offerExpiresAt)}` : 'Claim it now'}
          </AppText>
        </View>
        <Button title="Decline" variant="outline" fullWidth={false} onPress={() => setDeclineOpen(true)} disabled={waitlist.busy} />
        <Button title={isRsvp ? 'RSVP' : 'Buy Ticket'} fullWidth={false} onPress={onBuy} />
      </View>
    ) : soldOut || wl ? (
      <View style={styles.footerRow}>
        <View style={styles.flex}>
          <AppText variant="caption" secondary>
            {isRsvp ? 'Guest List' : 'Tickets'}
          </AppText>
          <AppText variant="h2" numberOfLines={1}>
            {wl ? `#${wl.position} on the waitlist` : isRsvp ? 'Full' : 'Sold out'}
          </AppText>
        </View>
        {wl ? (
          <Button
            title="Leave Waitlist"
            variant="outline"
            fullWidth={false}
            loading={waitlist.busy}
            onPress={() => void runWaitlist(waitlist.leave, 'You left the waitlist')}
            style={styles.cta}
          />
        ) : canJoinWaitlist ? (
          <Button
            title="Join Waitlist"
            fullWidth={false}
            loading={waitlist.busy}
            onPress={() => requireAuth(() => void runWaitlist(() => waitlist.join(), "You're on the waitlist. We'll notify you if a place opens up."))}
            style={styles.cta}
          />
        ) : null}
      </View>
    ) : null;
  const flyerW = width - FLYER_MARGIN * 2;
  const flyerH = flyerW / FLYER_ASPECT;
  const flyerTop = insets.top + HEADER_H;
  // The wave overlaps the hero's last WAVE_H points, so the flyer is centered in the band above it.
  const heroH = flyerTop + FLYER_GAP + flyerH + FLYER_GAP + WAVE_H;
  const longDesc = event.description.length > DESC_PREVIEW;
  const shownDesc =
    expanded || !longDesc ? event.description : `${event.description.slice(0, DESC_PREVIEW).replace(/\s+\S*$/, '')} `;

  return (
    <View style={styles.root}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}>
        <View style={[styles.hero, { height: heroH }]}>
          <Image source={{ uri: event.cover }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={22} transition={200} />
          <View style={[StyleSheet.absoluteFill, styles.scrim]} />
          <LinearGradient colors={['rgba(0,0,0,0.55)', 'transparent']} style={styles.topGrad} />
          <View style={[styles.flyerWrap, { top: flyerTop, bottom: WAVE_H }]}>
            {/* contain: the whole poster stays visible; any letterbox shows the blurred copy behind it. */}
            <Image
              source={{ uri: event.cover }}
              style={[styles.flyer, { width: flyerW, height: flyerH }]}
              contentFit="contain"
              transition={200}
              accessibilityLabel={`${event.title} flyer`}
            />
          </View>
        </View>

        {/* Figma View Event: the dark sheet meets the flyer backdrop along the same hill-shaped wave. */}
        <View style={styles.waveWrap}>
          <WaveEdge />
        </View>
        <View style={styles.sheet}>
          <AppText variant="caption" secondary style={styles.category}>
            {event.category === 'Music' ? 'Music Fest' : event.category}
          </AppText>
          <AppText variant="h1" style={styles.title}>
            {event.title}
          </AppText>
          {event.subtitle ? (
            <AppText secondary numberOfLines={1} style={styles.body14}>
              {event.subtitle}
            </AppText>
          ) : null}

          {org ? (
            <View style={styles.block}>
              <OrganizerRow org={org} eventId={event.id} />
            </View>
          ) : null}

          <InfoRow dark icon="calendar-outline" title={formatDateRange(event.startDate, event.endDate)} subtitle={formatTime(event.startDate)} />
          <InfoRow dark icon="location-outline" title={event.venueName} />

          <AppText variant="h3" style={styles.sectionTitle}>
            Description
          </AppText>
          <AppText secondary style={styles.description}>
            {shownDesc}
            {longDesc ? (
              <AppText
                variant="label"
                color={colors.primary}
                style={styles.readMore}
                onPress={() => {
                  haptic.selection();
                  setExpanded((v) => !v);
                }}
                suppressHighlighting>
                {expanded ? ' Read\u00A0Less' : 'Read\u00A0More..'}
              </AppText>
            ) : null}
          </AppText>

          <AppText variant="h3" style={styles.sectionTitle}>
            Attendees
          </AppText>
          <Pressable
            onPress={() => {
              haptic.light();
              setAttendeesOpen(true);
            }}
            style={styles.attendees}
            accessibilityRole="button"
            accessibilityLabel="View attendees">
            <AvatarStack uris={event.attendeeAvatars} size={34} />
            <AppText variant="label" style={styles.body14}>
              {event.attendees} + Guests
            </AppText>
          </Pressable>

          <AppText variant="h3" style={styles.sectionTitle}>
            Location
          </AppText>
          <View style={styles.addressRow}>
            <Icon name="location" size={18} color={colors.primary} />
            <AppText variant="caption" style={styles.address} numberOfLines={2}>
              {event.address}
            </AppText>
            <IconButton
              name={showMap ? 'close' : 'map-outline'}
              size={20}
              iconSize={12}
              backgroundColor={colors.primary}
              onPress={() => {
                haptic.selection();
                setShowMap((v) => !v);
              }}
              accessibilityLabel={showMap ? 'Hide map' : 'Show map'}
            />
          </View>
          {showMap ? (
            <EventMap coords={event.coords} title={event.venueName} address={event.address} height={125} style={styles.map} />
          ) : null}
        </View>
        {/* R4: report the event (POST /reports targetType=event; mock: kept locally). */}
        <Pressable
          onPress={() =>
            requireAuth(() =>
              setReportFor({ type: 'event', id: event.id, title: event.title, subtitle: event.venueName || event.city, image: event.cover || undefined }),
            )
          }
          hitSlop={8}
          style={styles.reportLink}
          accessibilityRole="button"
          accessibilityLabel="Report event">
          <Icon name="flag-outline" size={14} color={colors.textSecondary} />
          <AppText variant="caption" secondary>
            Report this event
          </AppText>
        </Pressable>
      </ScrollView>

      <View style={[styles.header, { top: insets.top }]}>
        <Header
          overlay
          title="Ticket Details"
          right={
            // The Figma "View Event" (opened from My Tickets) has only the back button.
            hasTicket ? undefined : (
              <>
                {shareUrl ? <IconButton name="share-social-outline" backgroundColor={GLASS} onPress={onShare} accessibilityLabel="Share" /> : null}
                {past ? null : (
                  <IconButton name="calendar-outline" backgroundColor={GLASS} onPress={onCalendar} accessibilityLabel="Add to calendar" />
                )}
              </>
            )
          }
        />
      </View>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(11,11,12,0)', 'rgba(11,11,12,0.92)', 'rgba(116,61,6,0.95)']}
          locations={[0, 0.35, 1]}
          style={StyleSheet.absoluteFill}
        />
        {past ? (
          // Completed events can't be bought any more; ticket holders are invited to review instead.
          <View style={styles.footerRow}>
            <View style={styles.flex}>
              <View style={styles.endedRow}>
                <Icon name="checkmark-circle" size={16} color={colors.textSecondary} />
                <AppText variant="title">Event ended</AppText>
              </View>
              <AppText variant="caption" secondary numberOfLines={1}>
                {hasTicket ? (hasReviewed ? 'Thanks for your review' : 'How was it?') : 'Tickets are no longer available'}
              </AppText>
            </View>
            {hasTicket ? (
              <Button
                title={hasReviewed ? 'See Reviews' : 'Leave a Review'}
                variant={hasReviewed ? 'white' : 'primary'}
                fullWidth={false}
                onPress={() => {
                  haptic.light();
                  router.push(hasReviewed ? `/event/${event.id}/reviews` : `/event/${event.id}/review`);
                }}
                style={styles.cta}
              />
            ) : null}
          </View>
        ) : hasTicket ? (
          // Figma Upcoming ticket: Request Refund + Ticket Order. Once requested, the first button opens Request Status.
          <View style={styles.footerRow}>
            {myOrderId ? (
              <Button
                title={refund ? 'Refund Status' : 'Request Refund'}
                variant="outline"
                style={styles.flex}
                onPress={() =>
                  router.push(
                    refund
                      ? { pathname: '/event/[id]/refund-status', params: { id: event.id, order: myOrderId } }
                      : { pathname: '/event/[id]/refund', params: { id: event.id } },
                  )
                }
              />
            ) : null}
            <Button title="Ticket Order" variant="white" style={styles.flex} onPress={() => router.push(`/event/${event.id}/ticket-order`)} />
          </View>
        ) : waitlistFooter ? (
          waitlistFooter
        ) : isRsvp ? (
          // Figma "View Event - RSVP": Guest List + spots left / RSVP; after confirming: You're going / Cancel RSVP.
          <View style={styles.footerRow}>
            <View style={styles.flex}>
              <AppText variant="caption" secondary>
                Guest List
              </AppText>
              {myRsvp ? (
                <AppText variant="h2">You're going</AppText>
              ) : (
                <View style={styles.priceRow}>
                  <AppText variant="h1">
                    {spotsLeft}/{capacity}
                  </AppText>
                  <AppText variant="caption" secondary>
                    Spots left
                  </AppText>
                </View>
              )}
            </View>
            {myRsvp ? (
              <Button title="Cancel RSVP" variant="outline" fullWidth={false} onPress={() => setCancelOpen(true)} style={styles.cta} />
            ) : (
              <Button title={full ? 'Full' : 'RSVP'} fullWidth={false} disabled={full} onPress={onBuy} style={styles.rsvpCta} />
            )}
          </View>
        ) : (
          <View style={styles.footerRow}>
            <View style={styles.flex}>
              <AppText variant="caption" secondary>
                Price
              </AppText>
              <View style={styles.priceRow}>
                <AppText variant="h1">{formatCurrency(lowestPrice, { decimals: 2 }).replace('$', '$ ')}</AppText>
                <AppText variant="caption" secondary>
                  /Ticket
                </AppText>
              </View>
            </View>
            <Button title="Buy Ticket" fullWidth={false} onPress={onBuy} style={styles.cta} />
          </View>
        )}
      </View>
      <AttendeesSheet event={event} visible={attendeesOpen} onClose={() => setAttendeesOpen(false)} />
      <ReportSheet target={reportFor} visible={!!reportFor} onClose={() => setReportFor(null)} />
      <ConfirmRsvpSheet visible={rsvpOpen} onClose={() => setRsvpOpen(false)} onConfirm={confirmRsvp} />
      <ConfirmDialog
        visible={cancelOpen}
        onClose={() => setCancelOpen(false)}
        placement="bottom"
        title="Cancel RSVP"
        message="Are you sure you want to cancel your RSVP?"
        cancelLabel="No, Keep It"
        confirmLabel="Yes, Cancel"
        confirmVariant="white"
        onConfirm={async () => {
          haptic.medium();
          if (API_ENABLED && myOrderId) {
            try {
              // E11: cancels a confirmed RSVP; the place returns to the event and the waitlist moves up.
              await ordersApi.cancel(myOrderId);
              void hydrateMyTickets().catch(() => undefined);
              void refreshEvent(event.id).catch(() => undefined);
            } catch (e) {
              const code = isApiError(e) ? e.code : '';
              toast(
                code === 'RSVP_CANCEL_CLOSED'
                  ? 'This event has started — RSVPs can no longer be cancelled'
                  : code === 'TICKET_ALREADY_USED'
                    ? 'You have already checked in'
                    : errorMessage(e, 'Could not cancel your RSVP'),
                'error',
              );
              return;
            }
          }
          cancelRsvp(event.id);
          toast('RSVP cancelled', 'info');
        }}
      />
      <ConfirmDialog
        visible={declineOpen}
        onClose={() => setDeclineOpen(false)}
        placement="bottom"
        title="Decline your place?"
        message="The held place goes to the next guest on the waitlist."
        cancelLabel="Keep It"
        confirmLabel="Decline"
        confirmVariant="white"
        onConfirm={() => void runWaitlist(waitlist.decline, 'Offer declined')}
      />
      {locked ? (
        <PasswordGate
          password={event.password ?? ''}
          verify={API_ENABLED ? (value) => unlockEventRemote(event.id, value) : undefined}
          onUnlock={() => unlockEvent(event.id)}
          onCancel={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  hero: { backgroundColor: colors.surface, overflow: 'hidden' },
  scrim: { backgroundColor: 'rgba(0,0,0,0.35)' },
  topGrad: { position: 'absolute', top: 0, left: 0, right: 0, height: 140 },
  flyerWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  flyer: { borderRadius: radius.xs },
  waveWrap: { marginTop: -WAVE_H },
  sheet: {
    backgroundColor: colors.bg,
    paddingHorizontal: layout.screenPadding,
    paddingTop: 12,
  },
  category: { fontSize: 13, lineHeight: 17 },
  body14: { fontSize: 14, lineHeight: 19 },
  title: { marginTop: 4 },
  block: { marginTop: 12, marginBottom: 4 },
  sectionTitle: { marginTop: 20, marginBottom: 8, fontSize: 16, lineHeight: 22 },
  description: { fontSize: 14, lineHeight: 21 },
  readMore: { fontSize: 14 },
  attendees: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  addressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  address: { flex: 1 },
  map: { marginBottom: 8 },
  reportLink: { flexDirection: 'row', alignItems: 'center', alignSelf: 'center', gap: 6, paddingVertical: 12, marginTop: 8 },
  header: { position: 'absolute', left: layout.screenPadding, right: layout.screenPadding },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: layout.screenPadding,
    paddingTop: 12,
  },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  endedRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  cta: { paddingHorizontal: 36 },
  rsvpCta: { paddingHorizontal: 44, minWidth: 130 },
});

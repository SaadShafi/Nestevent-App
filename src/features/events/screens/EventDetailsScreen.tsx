import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EventMap } from '@/components/EventMap';
import { WAVE_H, WaveEdge } from '@/components/WaveEdge';
import { AttendeesSheet } from '@/components/AttendeesSheet';
import { AppText, AvatarStack, Button, EmptyState, Header, Icon, IconButton, Screen, useToast } from '@/components/ui';
import { useEvent, useOrganization } from '@/hooks/useEvent';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { formatCurrency, formatDateRange, formatTime } from '@/lib/format';
import { isEventPast } from '@/lib/eventStatus';
import { haptic } from '@/lib/haptics';
import { useCartStore, useReviewsStore, useTicketsStore } from '@/store';
import { colors, layout, radius } from '@/theme';
import { isPubliclyPurchasable, lowestTicketPrice } from '@/lib/tickets';

import { InfoRow } from '../components/InfoRow';
import { OrganizerRow } from '../components/OrganizerRow';
import { addEventToCalendar, shareEvent } from '../utils';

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
  const hasTicket = useTicketsStore((s) => s.myTickets.some((t) => t.eventId === id));
  const hasReviewed = useReviewsStore((s) => s.reviews.some((r) => r.eventId === id && r.authorId === 'me'));
  const setCartEvent = useCartStore((s) => s.setEvent);

  const [expanded, setExpanded] = useState(false);
  const [showMap, setShowMap] = useState(true);
  const [rsvped, setRsvped] = useState(false);
  const [attendeesOpen, setAttendeesOpen] = useState(false);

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

  const onShare = () => shareEvent(event);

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
        setRsvped(true);
        haptic.success();
        toast('RSVP confirmed', 'success');
        return;
      }
      setCartEvent(event.id);
      router.push(`/event/${event.id}/tickets`);
    });

  const isRsvp = event.attendance === 'rsvp';
  const past = isEventPast(event);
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
      </ScrollView>

      <View style={[styles.header, { top: insets.top }]}>
        <Header
          overlay
          title="Ticket Details"
          right={
            // The Figma "View Event" (opened from My Tickets) has only the back button.
            hasTicket ? undefined : (
              <>
                <IconButton name="share-social-outline" backgroundColor={GLASS} onPress={onShare} accessibilityLabel="Share" />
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
          <Button title="Ticket Order" variant="white" onPress={() => router.push(`/event/${event.id}/ticket-order`)} />
        ) : (
          <View style={styles.footerRow}>
            <View style={styles.flex}>
              <AppText variant="caption" secondary>
                Price
              </AppText>
              <View style={styles.priceRow}>
                <AppText variant="h1">{isRsvp ? 'Free' : formatCurrency(lowestPrice, { decimals: 2 }).replace('$', '$ ')}</AppText>
                <AppText variant="caption" secondary>
                  /Ticket
                </AppText>
              </View>
            </View>
            <Button
              title={isRsvp ? (rsvped ? 'RSVP Confirmed' : 'RSVP') : 'Buy Ticket'}
              fullWidth={false}
              disabled={rsvped}
              onPress={onBuy}
              style={styles.cta}
            />
          </View>
        )}
      </View>
      <AttendeesSheet event={event} visible={attendeesOpen} onClose={() => setAttendeesOpen(false)} />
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
});

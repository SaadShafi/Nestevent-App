import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { API_ENABLED } from '@/api/config';
import { AttendeesSheet } from '@/components/AttendeesSheet';
import { EventMap } from '@/components/EventMap';
import { AppText, AvatarStack, Header, Icon, IconButton, Toggle } from '@/components/ui';
import type { EventItem, Organization, TicketType } from '@/data/types';
import { InfoRow } from '@/features/events/components/InfoRow';
import { isEventPast } from '@/lib/eventStatus';
import { formatCompact, formatDateRange, formatTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { colors, layout, radius } from '@/theme';

import { TicketTypeCard } from '../../shared/TicketTypeCard';
import { GUEST_AVATARS } from '../../shared/utils';

/**
 * Figma View Event (alpha feedback): nearly full-width flyer (16pt margins), square-ish, vertically centered
 * between the overlay header and the details sheet. contentFit="contain" keeps the whole poster visible.
 */
const FLYER_MARGIN = 16;
const FLYER_ASPECT = 0.85;
const HEADER_H = 56;
const FLYER_GAP = 20;
/** The details sheet's rounded top overlaps the hero by this much. */
const SHEET_OVERLAP = 36;
export const GLASS = 'rgba(0,0,0,0.45)';

type Props = {
  event: EventItem;
  org?: Organization;
  headerTitle: string;
  headerRight?: ReactNode;
  footer: ReactNode;
  /** Omit for a read-only page (Door Manager): hides the attendees switch. */
  onToggleAttendees?: (v: boolean) => void;
  /** Omit for a read-only page (Door Manager): hides Choose Ticket Type. */
  onEditTicket?: (tt: TicketType) => void;
  /** Extra sections rendered under the ticket types (organizer action rows). */
  children?: ReactNode;
};

/**
 * Organizer-side event page (Review Event / View Event). Mirrors the guest Event Details layout:
 * blurred flyer hero, overlay header, details sheet with attendees toggle, map and ticket types.
 */
export function EventOverview({ event, org, headerTitle, headerRight, footer, onToggleAttendees, onEditTicket, children }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [showMap, setShowMap] = useState(true);
  const [attendeesOpen, setAttendeesOpen] = useState(false);
  // Once the hero scrolls away the overlay header gets a solid background so it doesn't collide with content.
  const [scrolled, setScrolled] = useState(false);
  // API mode: only the server's attendee count / avatars — never stock faces or a made-up "50 +".
  const avatars = API_ENABLED ? event.attendeeAvatars : event.attendeeAvatars.length ? event.attendeeAvatars : GUEST_AVATARS;
  const guests = API_ENABLED ? event.attendees : event.attendees || 50;
  const guestLabel = API_ENABLED ? (guests > 0 ? `${guests} ${guests === 1 ? 'Guest' : 'Guests'}` : 'No guests yet') : `${guests} + Guests`;
  const past = isEventPast(event);
  const flyerW = width - FLYER_MARGIN * 2;
  const flyerH = flyerW / FLYER_ASPECT;
  const flyerTop = insets.top + HEADER_H;
  const heroH = flyerTop + FLYER_GAP + flyerH + FLYER_GAP + SHEET_OVERLAP;

  return (
    <View style={styles.root}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}
        scrollEventThrottle={32}
        onScroll={(e) => {
          const beyond = e.nativeEvent.contentOffset.y > heroH - 120;
          if (beyond !== scrolled) setScrolled(beyond);
        }}>
        <View style={[styles.hero, { height: heroH }]}>
          <Image source={{ uri: event.cover }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={22} transition={200} />
          <View style={[StyleSheet.absoluteFill, styles.scrim]} />
          <LinearGradient colors={['rgba(0,0,0,0.55)', 'transparent']} style={styles.topGrad} />
          {/* Fades the blurred backdrop (not the flyer) into the sheet. */}
          <LinearGradient colors={['transparent', colors.bg]} style={styles.bottomGrad} />
          <View style={[styles.flyerWrap, { top: flyerTop, bottom: SHEET_OVERLAP }]}>
            <Image
              source={{ uri: event.cover }}
              style={[styles.flyer, { width: flyerW, height: flyerH }]}
              contentFit="contain"
              transition={200}
              accessibilityLabel={`${event.title} flyer`}
            />
          </View>
        </View>

        <View style={styles.sheet}>
          <View style={styles.categoryRow}>
            <AppText variant="caption" secondary style={styles.flex}>
              {event.category}
            </AppText>
            {past ? (
              <View style={styles.pastBadge}>
                <Icon name="time-outline" size={12} color={colors.textSecondary} />
                <AppText variant="captionMedium" secondary>
                  Past event
                </AppText>
              </View>
            ) : null}
          </View>
          <AppText variant="h1" style={styles.title}>
            {event.title}
          </AppText>
          {event.subtitle ? (
            <AppText secondary numberOfLines={1}>
              {event.subtitle}
            </AppText>
          ) : null}

          {org ? (
            <View style={styles.orgRow}>
              <Image source={{ uri: org.logo }} style={styles.logo} contentFit="cover" />
              <View style={styles.flex}>
                <AppText variant="title">{org.name}</AppText>
                <View style={styles.rating}>
                  <Icon name="star" size={13} color={colors.primary} />
                  <AppText variant="captionMedium" color={colors.primary}>
                    {org.rating.toFixed(1)}
                  </AppText>
                  <AppText variant="caption" secondary>
                    ({formatCompact(org.ratingCount)}+)
                  </AppText>
                </View>
              </View>
            </View>
          ) : null}

          <InfoRow icon="calendar-outline" title={formatDateRange(event.startDate, event.endDate)} subtitle={formatTime(event.startDate)} />
          <InfoRow icon="location-outline" title={event.venueName || 'Venue to be announced'} />

          <AppText variant="h3" style={styles.sectionTitle}>
            Event Details
          </AppText>
          <AppText secondary style={styles.description}>
            {event.description || 'No description yet.'}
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
            {avatars.length ? <AvatarStack uris={avatars} size={34} /> : null}
            <AppText variant="label" secondary>
              {guestLabel}
            </AppText>
            <Icon name="chevron-forward" size={16} color={colors.textMuted} />
          </Pressable>
          {onToggleAttendees ? (
            <View style={styles.toggleRow}>
              <AppText variant="bodyMedium" style={styles.flex}>
                Show Attendees List to Public
              </AppText>
              <Toggle
                value={event.showAttendeesPublic}
                onValueChange={(v) => {
                  haptic.selection();
                  onToggleAttendees(v);
                }}
              />
            </View>
          ) : null}

          <AppText variant="h3" style={styles.sectionTitle}>
            Location
          </AppText>
          <View style={styles.addressRow}>
            <Icon name="location" size={18} color={colors.primary} />
            <AppText variant="label" style={styles.flex} numberOfLines={2}>
              {event.address || 'Add a location'}
            </AppText>
            <IconButton
              name="close"
              size={24}
              iconSize={14}
              backgroundColor={colors.primary}
              onPress={() => setShowMap((v) => !v)}
              accessibilityLabel={showMap ? 'Hide map' : 'Show map'}
            />
          </View>
          {showMap ? <EventMap coords={event.coords} title={event.venueName} address={event.address} height={150} style={styles.map} /> : null}

          {onEditTicket && event.ticketTypes.length ? (
            <>
              <AppText variant="h3" style={styles.sectionTitle}>
                Choose Ticket Type
              </AppText>
              {event.ticketTypes.map((tt) => (
                <TicketTypeCard key={tt.id} ticket={tt} editLink={() => onEditTicket(tt)} />
              ))}
            </>
          ) : null}

          {children}
        </View>
      </ScrollView>

      <View style={[styles.header, { paddingTop: insets.top }, scrolled && styles.headerSolid]}>
        <Header overlay title={headerTitle} right={headerRight} style={styles.headerRow} />
      </View>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>{footer}</View>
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
  bottomGrad: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 120 },
  sheet: {
    marginTop: -SHEET_OVERLAP,
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    paddingHorizontal: layout.screenPadding,
    paddingTop: 24,
  },
  categoryRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pastBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceHigh,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  title: { marginTop: 4 },
  orgRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, marginTop: 12, marginBottom: 4 },
  logo: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceHigh },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  sectionTitle: { marginTop: 20, marginBottom: 8 },
  description: { lineHeight: 22 },
  attendees: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  addressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  map: { marginBottom: 8 },
  header: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: layout.screenPadding },
  headerSolid: { backgroundColor: colors.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  headerRow: { marginBottom: 0 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: layout.screenPadding,
    paddingTop: 12,
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});

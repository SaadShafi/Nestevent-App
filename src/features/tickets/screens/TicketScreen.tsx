import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as MediaLibrary from 'expo-media-library/legacy';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { API_ENABLED, errorMessage, mapTicket, refreshEvent, type TicketDto } from '@/api';
import { getTicketRemote, refreshMyTicketsRemote, transferTicketRemote } from '@/api/ext/guest';
import { AppText, BottomSheet, Button, EmptyState, Header, Icon, IconButton, Input, Screen, useToast } from '@/components/ui';
import { useEvent } from '@/hooks/useEvent';
import { isEventPast } from '@/lib/eventStatus';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { shareContent } from '@/lib/share';
import { formatValidity, ticketValidity, validityState, validityWindow } from '@/lib/ticketing';
import { useReviewsStore, useTicketsStore } from '@/store';
import { colors, radius } from '@/theme';

type QrRef = { toDataURL: (cb: (base64: string) => void) => void } | null;

export function TicketScreen() {
  const router = useRouter();
  const toast = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const stored = useTicketsStore((s) => s.myTickets.find((t) => t.id === id));
  // API mode: GET /tickets/:id for the current QR (`qrPayload` rotates on transfer), status and transferability.
  const [remote, setRemote] = useState<TicketDto | null>(null);
  const [fetching, setFetching] = useState(API_ENABLED);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [recipient, setRecipient] = useState('');
  const [recipientError, setRecipientError] = useState<string | undefined>();
  const [transferring, setTransferring] = useState(false);
  const ticket = remote ? { ...(stored ?? mapTicket(remote)), qrValue: remote.qrPayload, scanned: remote.status === 'used' } : stored;
  const event = useEvent(ticket?.eventId);

  useEffect(() => {
    if (!API_ENABLED || !id) return;
    let live = true;
    getTicketRemote(id)
      .then((t) => {
        if (!live) return;
        setRemote(t);
        setFetchError(null);
        // Opened from a notification before the catalog has this event.
        void refreshEvent(t.eventId).catch(() => undefined);
      })
      .catch((e) => live && setFetchError(errorMessage(e, 'Could not load this ticket')))
      .finally(() => live && setFetching(false));
    return () => {
      live = false;
    };
  }, [id]);
  const reviewed = useReviewsStore((s) => s.reviews.some((r) => r.eventId === ticket?.eventId && r.authorId === 'me'));
  const qrRef = useRef<QrRef>(null);
  const [saving, setSaving] = useState(false);

  if (!ticket || !event) {
    return (
      <Screen>
        <Header title="Ticket" />
        {fetching ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : (
          <EmptyState icon="ticket-outline" title="Ticket not found" message={fetchError ?? undefined} />
        )}
      </Screen>
    );
  }

  const canTransfer = API_ENABLED && !!remote?.transferable && remote.status === 'valid' && !isEventPast(event);

  /** POST /tickets/:id/transfer to another app user by email or phone (E.164). */
  const onTransfer = async () => {
    const v = recipient.trim();
    const isEmail = v.includes('@');
    const phone = v.replace(/[\s()-]/g, '');
    if (isEmail ? !/^\S+@\S+\.\S+$/.test(v) : !/^\+?\d{7,15}$/.test(phone)) {
      setRecipientError('Enter an email or a phone number with country code');
      return;
    }
    setTransferring(true);
    try {
      const res = await transferTicketRemote(ticket.id, isEmail ? { email: v.toLowerCase() } : { phone: phone.startsWith('+') ? phone : `+${phone}` });
      haptic.success();
      setTransferOpen(false);
      toast(res.recipient?.name ? `Ticket sent to ${res.recipient.name}` : 'Ticket transferred', 'success');
      void refreshMyTicketsRemote().catch(() => undefined);
      if (router.canGoBack()) router.back();
    } catch (e) {
      haptic.error();
      setRecipientError(errorMessage(e, 'Could not transfer this ticket'));
    } finally {
      setTransferring(false);
    }
  };

  // Ticket Validity. API mode (T1): the server's window and display state; type `event` = no rule (valid until
  // the event ends), so nothing extra is shown. `validUntil` is exclusive, and absent means "No expiry".
  // Mock mode: computed from the ticket type's rule while the event has validity switched on.
  const sv = remote?.validity;
  const serverRule = API_ENABLED && !!sv?.display && sv.type !== 'event';
  const tt = event.ticketTypes.find((t) => t.id === ticket.ticketTypeId);
  const rule = !API_ENABLED && event.validityEnabled ? ticketValidity(tt) : undefined;
  const dateOnly = serverRule ? sv.type === 'date_only' : rule?.mode === 'date';
  const win = serverRule
    ? { from: sv.validFrom ? new Date(sv.validFrom) : undefined, until: sv.validUntil ? new Date(new Date(sv.validUntil).getTime() - (dateOnly ? 1 : 0)) : undefined }
    : validityWindow(rule, ticket.purchasedAt);
  const vState = serverRule ? sv.display! : rule ? validityState(win) : null;

  const onShare = () =>
    shareContent({
      title: event.title,
      message: `My ticket for ${event.title} — ${ticket.qty} × ${ticket.ticketTypeName}`,
      url: `https://nest.app/t/${ticket.id}`,
    });

  const onDownload = () => {
    if (!qrRef.current || saving) return;
    setSaving(true);
    haptic.light();
    qrRef.current.toDataURL(async (base64) => {
      try {
        const file = new File(Paths.cache, `nest-ticket-${ticket.id}.png`);
        file.write(base64, { encoding: 'base64' });
        const perm = await MediaLibrary.requestPermissionsAsync(true);
        if (perm.status !== 'granted') {
          toast('Photos permission is required', 'error');
          return;
        }
        await MediaLibrary.saveToLibraryAsync(file.uri);
        haptic.success();
        toast('QR saved to Photos', 'success');
      } catch (e) {
        haptic.error();
        toast(e instanceof Error ? e.message : 'Could not save QR code', 'error');
      } finally {
        setSaving(false);
      }
    });
  };

  return (
    <Screen
      scroll
      footer={
        <View style={styles.footer}>
          <Button
            title="Share Via"
            variant="surface"
            style={styles.flex}
            left={<Icon name="share-social" size={18} color={colors.white} />}
            onPress={onShare}
          />
          <Button
            title="Download QR"
            style={styles.flex}
            loading={saving}
            left={<Icon name="download-outline" size={18} color={colors.white} />}
            onPress={onDownload}
          />
        </View>
      }>
      <Header
        title="Ticket"
        right={
          canTransfer ? (
            <IconButton
              name="gift-outline"
              onPress={() => {
                setRecipient('');
                setRecipientError(undefined);
                setTransferOpen(true);
              }}
              accessibilityLabel="Transfer ticket"
            />
          ) : (
            <IconButton name="arrow-redo-outline" onPress={onShare} accessibilityLabel="Share ticket" />
          )
        }
      />

      <View style={styles.cover}>
        <Image source={{ uri: event.cover }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
        <LinearGradient colors={['transparent', 'rgba(0,0,0,0.9)']} style={styles.coverGrad} />
        <View style={styles.coverBody}>
          <View style={styles.pills}>
            <View style={styles.pill}>
              <AppText variant="captionMedium">{ticket.qty} Tickets</AppText>
            </View>
            {ticket.scanned ? (
              <View style={[styles.pill, styles.scanned]}>
                <Icon name="checkmark-done" size={12} color={colors.success} />
                <AppText variant="captionMedium" color={colors.success}>
                  Scanned
                </AppText>
              </View>
            ) : null}
            {isEventPast(event) ? (
              <View style={[styles.pill, styles.ended]}>
                <AppText variant="captionMedium">Ended</AppText>
              </View>
            ) : null}
          </View>
          <View style={styles.titleRow}>
            <AppText variant="h1" numberOfLines={2} style={styles.title}>
              {event.title}
            </AppText>
            <Icon name="checkmark-circle" size={22} color={colors.primary} />
          </View>
        </View>
      </View>

      <View style={styles.stub}>
        <AppText variant="caption" secondary>
          Place
        </AppText>
        <AppText variant="title" style={styles.place}>
          {event.venueName}, in {event.city}, {event.country === 'USA' ? 'US' : event.country}
        </AppText>

        {vState ? (
          <View style={styles.validity}>
            <View style={styles.validityHead}>
              <AppText variant="title" style={styles.flex} numberOfLines={1}>
                {ticket.ticketTypeName}
              </AppText>
              <View style={[styles.vPill, vState === 'expired' ? styles.vPillBad : styles.vPillOk]}>
                <Icon
                  name={vState === 'expired' ? 'close-circle' : vState === 'upcoming' ? 'time' : 'checkmark-circle'}
                  size={16}
                  color={vState === 'expired' ? colors.danger : vState === 'upcoming' ? colors.warning : colors.success}
                />
                <AppText variant="label">{vState === 'expired' ? 'Expired' : vState === 'upcoming' ? 'Upcoming' : 'Valid'}</AppText>
              </View>
            </View>
            <View style={styles.validityRow}>
              <ValidityCell label="Valid From" value={win.from ? formatValidity(win.from, dateOnly) : 'Any time'} />
              <View style={styles.vDivider} />
              <ValidityCell label="Valid Until" value={win.until ? formatValidity(win.until, dateOnly) : 'No expiry'} />
            </View>
          </View>
        ) : null}

        <View style={styles.tiles}>
          <Tile value={`${ticket.qty}`} label="Person" />
          <Tile value={ticket.ticketTypeName} label="Class" />
          <Tile value={formatCurrency(ticket.cost)} label="Cost" />
        </View>

        <AppText variant="caption" secondary center style={styles.scanLabel}>
          Scan this QR Code
        </AppText>
        <View style={styles.divider}>
          <View style={[styles.notch, styles.notchLeft]} />
          <View style={styles.dashed} />
          <View style={[styles.notch, styles.notchRight]} />
        </View>

        <View style={styles.qr}>
          <QRCode
            value={ticket.qrValue}
            size={150}
            color={colors.white}
            backgroundColor={colors.surface}
            getRef={(c) => {
              qrRef.current = c;
            }}
          />
        </View>
      </View>

      {vState === 'expired' ? (
        <View style={styles.expired}>
          <Icon name="close-circle" size={23} color={colors.danger} />
          <AppText variant="bodyMedium" style={styles.flex}>
            This ticket has expired and is no longer valid for entry
          </AppText>
        </View>
      ) : null}

      {isEventPast(event) ? (
        <Button
          title={reviewed ? 'View Reviews' : 'Leave a Review'}
          variant="white"
          size="md"
          style={styles.review}
          left={<Icon name={reviewed ? 'star' : 'star-outline'} size={18} color={colors.textInverse} />}
          onPress={() =>
            router.push({ pathname: reviewed ? '/event/[id]/reviews' : '/event/[id]/review', params: { id: event.id } })
          }
        />
      ) : null}

      <BottomSheet visible={transferOpen} onClose={() => setTransferOpen(false)} title="Transfer Ticket">
        <AppText secondary style={styles.sheetCopy}>
          Send this ticket to another Nest user. Their QR code replaces yours, and this ticket leaves your wallet.
        </AppText>
        <Input
          placeholder="Email or phone (+1 555…)"
          value={recipient}
          onChangeText={(t) => {
            setRecipient(t);
            if (recipientError) setRecipientError(undefined);
          }}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          returnKeyType="send"
          onSubmitEditing={() => void onTransfer()}
          error={recipientError}
        />
        <Button title="Transfer" variant="white" loading={transferring} onPress={() => void onTransfer()} />
      </BottomSheet>
    </Screen>
  );
}

function ValidityCell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.flex}>
      <AppText variant="label">{label}</AppText>
      <View style={styles.vValue}>
        <Icon name="calendar-outline" size={12} color={colors.textSecondary} />
        <AppText variant="caption" secondary numberOfLines={1} style={styles.flex}>
          {value}
        </AppText>
      </View>
    </View>
  );
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.tile}>
      <AppText variant="h2" numberOfLines={1}>
        {value}
      </AppText>
      <AppText variant="caption" secondary>
        {label}
      </AppText>
    </View>
  );
}

const NOTCH = 28;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  loading: { marginTop: 48 },
  sheetCopy: { marginBottom: 16 },
  footer: { flexDirection: 'row', gap: 12 },
  cover: { height: 220, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: colors.surface, marginTop: 4 },
  coverGrad: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 150 },
  coverBody: { position: 'absolute', left: 16, right: 16, bottom: 16, gap: 10 },
  pills: { flexDirection: 'row', gap: 8 },
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  scanned: { backgroundColor: 'rgba(34,197,94,0.2)' },
  ended: { backgroundColor: 'rgba(0,0,0,0.6)' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flexShrink: 1 },
  stub: { marginTop: 16, backgroundColor: colors.surface, borderRadius: radius.xl, padding: 16, overflow: 'hidden' },
  place: { marginTop: 2 },
  tiles: { flexDirection: 'row', gap: 10, marginTop: 16 },
  tile: { flex: 1, backgroundColor: colors.bg, borderRadius: radius.lg, paddingVertical: 16, alignItems: 'center', gap: 2 },
  scanLabel: { marginTop: 22 },
  divider: { flexDirection: 'row', alignItems: 'center', height: NOTCH, marginTop: 10, marginHorizontal: -16 },
  dashed: { flex: 1, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border, marginHorizontal: 4 },
  notch: { width: NOTCH, height: NOTCH, borderRadius: NOTCH / 2, backgroundColor: colors.bg },
  notchLeft: { marginLeft: -NOTCH / 2 },
  notchRight: { marginRight: -NOTCH / 2 },
  qr: { alignItems: 'center', paddingVertical: 20 },
  review: { marginTop: 16 },
  validity: { marginTop: 16, gap: 16 },
  validityHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  vPill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 36, borderRadius: radius.pill },
  vPillOk: { backgroundColor: colors.successSoft },
  vPillBad: { backgroundColor: colors.dangerSoft },
  validityRow: { flexDirection: 'row', alignItems: 'stretch', gap: 16 },
  vDivider: { width: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  vValue: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  expired: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, backgroundColor: colors.dangerSoft, borderRadius: radius.lg, padding: 10, paddingRight: 16 },
});

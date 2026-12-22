import { CameraView, useCameraPermissions } from 'expo-camera';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  API_ENABLED,
  errorMessage,
  isApiError,
  loadOfflineRoster,
  mapHostTicket,
  NETWORK_ERROR,
  pendingOfflineScans,
  prepareOffline,
  scanningApi,
  scanOffline,
  syncOffline,
  TIMEOUT,
  type ScanResult,
} from '@/api';
import type { ScanResultDto } from '@/api/types';
import { AppText, BottomSheet, Button, Icon, IconButton, Input, Screen, useToast } from '@/components/ui';
import type { Ticket } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { useTicketsStore } from '@/store';
import { colors, layout, radius } from '@/theme';

import { HolderTicketsSheet } from '../components/HolderTicketsSheet';
import { useScanStats } from '../useScanStats';
import { ticketsForHolder } from '../utils';

const FRAME = 260;
const GLASS = 'rgba(0,0,0,0.45)';
const GLASS_BORDER = 'rgba(255,255,255,0.25)';

type Holder = { name: string; avatar?: string };

/** API mode: the scanned ticket + the holder's other tickets for this event (`holderTickets` excludes the scanned one). */
function remoteHolderTickets(r: ScanResultDto): Ticket[] {
  const all = [...(r.ticket ? [r.ticket] : []), ...(r.holderTickets ?? [])];
  const seen = new Set<string>();
  return all.filter((t) => !seen.has(t.id) && !!seen.add(t.id)).map(mapHostTicket);
}

/** Scan Ticket — full-screen QR scanner with torch, manual entry and a post-scan holder sheet. */
export function ScanTicketScreen() {
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [permission, requestPermission] = useCameraPermissions();
  const scanTicket = useTicketsStore((s) => s.scanTicket);
  const soldTickets = useTicketsStore((s) => s.soldTickets);
  const myTickets = useTicketsStore((s) => s.myTickets);

  const lockedRef = useRef(false);
  const [torch, setTorch] = useState(false);
  const [holder, setHolder] = useState<Holder | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [code, setCode] = useState('');
  /** EVT-09: roster downloaded for offline scanning, and admissions waiting to upload. */
  const [offlineReady, setOfflineReady] = useState(false);
  const [pending, setPending] = useState(0);
  const scanStats = useScanStats(id);
  /** API mode: holder tickets from the last scan result (never the local mock pool). */
  const [remoteTickets, setRemoteTickets] = useState<Ticket[]>([]);

  const syncPending = useCallback(async () => {
    if (!API_ENABLED || !id) return;
    try {
      const r = await syncOffline(id);
      if (r.results.length) {
        const rejected = r.results.filter((x) => x.outcome !== 'accepted').length;
        toast(rejected ? `Synced ${r.accepted} offline scans, ${rejected} conflicts` : `Synced ${r.accepted} offline scans`, rejected ? 'info' : 'success');
      }
    } catch {
      // Still offline — keep the queue for the next attempt.
    }
    setPending(await pendingOfflineScans(id));
  }, [id, toast]);

  // While online: download the guest list for offline use and upload any queued admissions.
  useEffect(() => {
    if (!API_ENABLED || !id) return;
    void loadOfflineRoster(id).then((r) => r && setOfflineReady(true));
    void prepareOffline(id)
      .then(() => setOfflineReady(true))
      .catch(() => undefined);
    void syncPending();
  }, [id, syncPending]);

  const holderTickets = useMemo(
    () => (API_ENABLED ? (holder ? remoteTickets : []) : holder && id ? ticketsForHolder(holder.name, id, soldTickets, myTickets) : []),
    [holder, id, soldTickets, myTickets, remoteTickets],
  );

  const handleScan = useCallback(
    (data: string) => {
      if (lockedRef.current) return;
      lockedRef.current = true;
      if (API_ENABLED && id) {
        void scanRemote(id, data.trim());
        return;
      }
      const res = scanTicket(data.trim());
      if (res.ok && res.ticket) {
        haptic.success();
        setHolder({ name: res.ticket.holderName, avatar: res.ticket.holderAvatar });
        return;
      }
      haptic.error();
      toast(res.reason ?? 'Invalid ticket', 'error');
      if (res.ticket) {
        // Already scanned: still show the holder so the door team can review their tickets.
        setHolder({ name: res.ticket.holderName, avatar: res.ticket.holderAvatar });
        return;
      }
      setTimeout(() => {
        lockedRef.current = false;
      }, 1500);
    },
    [scanTicket, toast],
  );

  /** API mode: POST /events/:id/scan with the QR content verbatim; the server decides validity (EVT-07). */
  const scanRemote = async (eventId: string, qr: string) => {
    try {
      const r = await scanningApi.scan(eventId, qr);
      scanStats.refresh();
      const holderInfo = r.holder?.name ? { name: r.holder.name, avatar: r.holder.avatar } : r.ticket ? { name: r.ticket.holderName || r.ticket.holder?.name || 'Guest' } : null;
      setRemoteTickets(remoteHolderTickets(r));
      if (r.result === 'valid') {
        haptic.success();
        if (r.ticket) useTicketsStore.getState().markScanned(r.ticket.id);
      } else {
        haptic.error();
        toast(r.message ?? SCAN_MESSAGES[r.result] ?? 'Invalid ticket', 'error');
      }
      if (holderInfo) {
        setHolder(holderInfo);
        return;
      }
    } catch (e) {
      if (isApiError(e) && (e.code === NETWORK_ERROR || e.code === TIMEOUT) && offlineReady) {
        // No connection: validate against the downloaded roster and queue the admission.
        const r = await scanOffline(eventId, qr);
        setPending(await pendingOfflineScans(eventId));
        if (r.result === 'valid') haptic.success();
        else {
          haptic.error();
          toast(r.message, 'error');
        }
        if (r.ticket?.holderName) {
          const rt = r.ticket;
          const admitted = r.result === 'valid' || r.result === 'already_used';
          setRemoteTickets([
            {
              id: rt.id,
              orderId: '',
              eventId,
              ticketTypeId: rt.ticketTypeId,
              ticketTypeName: rt.ticketTypeName,
              holderName: rt.holderName ?? '',
              qty: 1,
              cost: 0,
              qrValue: '',
              scanned: admitted,
              scannedAt: admitted ? new Date().toISOString() : undefined,
              purchasedAt: new Date().toISOString(),
            },
          ]);
          setHolder({ name: rt.holderName ?? '' });
          return;
        }
      } else {
        haptic.error();
        toast(errorMessage(e, 'Could not verify this ticket'), 'error');
      }
    }
    setTimeout(() => {
      lockedRef.current = false;
    }, 1500);
  };

  /** Per-ticket Scan inside the holder sheet (API mode): refresh counts and the holder's tickets. */
  const onSheetScan = (r: ScanResultDto) => {
    scanStats.refresh();
    if (r.ticket) {
      const updated = mapHostTicket(r.ticket);
      setRemoteTickets((list) => list.map((t) => (t.id === updated.id ? updated : t)));
    }
  };

  const closeResult = () => {
    setHolder(null);
    setRemoteTickets([]);
    lockedRef.current = false;
  };

  const checkManual = () => {
    const value = code.trim();
    if (!value) {
      haptic.error();
      toast('Enter a ticket code', 'error');
      return;
    }
    setManualOpen(false);
    setCode('');
    setTimeout(() => handleScan(value), 350);
  };

  const testScan = () => {
    const forEvent = soldTickets.filter((t) => t.eventId === id);
    const next = forEvent.find((t) => !t.scanned);
    if (!next) {
      haptic.error();
      toast(forEvent.length ? 'Every ticket for this event is already scanned' : 'No tickets have been sold for this event yet', 'info');
      return;
    }
    handleScan(next.qrValue);
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace(`/organizer/event/${id}`));

  if (!permission?.granted) {
    return (
      <Screen edges={['top', 'bottom']}>
        <View style={styles.permHeader}>
          <IconButton name="close" onPress={close} accessibilityLabel="Close scanner" />
        </View>
        <View style={styles.permBody}>
          <View style={styles.permIcon}>
            <Icon name="scan-outline" size={34} color={colors.primary} />
          </View>
          <AppText variant="displaySm" center>
            Scan Ticket
          </AppText>
          <AppText center secondary style={styles.permText}>
            Nest needs camera access to read attendee QR codes at the door.
          </AppText>
          <Button
            title="Grant permission"
            onPress={async () => {
              const res = await requestPermission();
              if (!res.granted) toast('Camera permission is required to scan tickets', 'error');
            }}
            style={styles.permCta}
          />
          {API_ENABLED ? null : <Button title="Test scan" variant="surface" onPress={testScan} />}
        </View>
        <HolderTicketsSheet
          visible={!!holder}
          onClose={closeResult}
          holderName={holder?.name ?? ''}
          holderAvatar={holder?.avatar}
          tickets={holderTickets}
          eventId={API_ENABLED ? id : undefined}
          onRemoteScan={onSheetScan}
        />
      </Screen>
    );
  }

  return (
    <View style={styles.root}>
      {isFocused ? (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={holder || manualOpen ? undefined : (r) => handleScan(r.data)}
        />
      ) : null}

      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <IconButton name="close" backgroundColor={GLASS} borderColor={GLASS_BORDER} onPress={close} accessibilityLabel="Close scanner" />
        <AppText variant="h3" center style={styles.title}>
          Scan Ticket
        </AppText>
        <IconButton
          name={torch ? 'flash' : 'flash-off-outline'}
          color={torch ? colors.primary : colors.white}
          backgroundColor={GLASS}
          borderColor={GLASS_BORDER}
          onPress={() => setTorch((v) => !v)}
          accessibilityLabel={torch ? 'Turn torch off' : 'Turn torch on'}
        />
      </View>

      <View style={styles.center} pointerEvents="none">
        <View style={styles.frame}>
          <View style={[styles.corner, styles.tl]} />
          <View style={[styles.corner, styles.tr]} />
          <View style={[styles.corner, styles.bl]} />
          <View style={[styles.corner, styles.br]} />
        </View>
        <AppText variant="label" center style={styles.caption}>
          Align the QR code within the frame
        </AppText>
      </View>

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
        {scanStats.stats ? (
          <AppText variant="label" center style={styles.caption}>
            {scanStats.stats.scanned} / {scanStats.stats.total} checked in · {scanStats.stats.remaining} to go
          </AppText>
        ) : null}
        <Pressable onPress={() => setManualOpen(true)} hitSlop={8} style={styles.manual}>
          <Icon name="keypad-outline" size={16} color={colors.white} />
          <AppText variant="label">Enter code manually</AppText>
        </Pressable>
        {API_ENABLED ? (
          pending > 0 ? (
            <Button title={`Sync ${pending} offline scan${pending === 1 ? '' : 's'}`} variant="surface" size="sm" fullWidth={false} onPress={syncPending} style={styles.test} />
          ) : offlineReady ? (
            <AppText variant="caption" secondary center>
              Guest list saved for offline scanning
            </AppText>
          ) : null
        ) : (
          <Button title="Test scan" variant="surface" size="sm" fullWidth={false} onPress={testScan} style={styles.test} />
        )}
      </View>

      <BottomSheet visible={manualOpen} onClose={() => setManualOpen(false)} title="Enter ticket code">
        <Input
          placeholder="NEST|tk_h1|…  or ticket id"
          value={code}
          onChangeText={setCode}
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={checkManual}
        />
        <Button title="Check ticket" variant="white" onPress={checkManual} />
      </BottomSheet>

      <HolderTicketsSheet
          visible={!!holder}
          onClose={closeResult}
          holderName={holder?.name ?? ''}
          holderAvatar={holder?.avatar}
          tickets={holderTickets}
          eventId={API_ENABLED ? id : undefined}
          onRemoteScan={onSheetScan}
        />
    </View>
  );
}

export default ScanTicketScreen;

const CORNER = 34;
const THICK = 4;

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.black },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: layout.screenPadding,
  },
  title: { flex: 1 },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 20 },
  frame: { width: FRAME, height: FRAME },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: colors.primary },
  tl: { top: 0, left: 0, borderTopWidth: THICK, borderLeftWidth: THICK, borderTopLeftRadius: radius.md },
  tr: { top: 0, right: 0, borderTopWidth: THICK, borderRightWidth: THICK, borderTopRightRadius: radius.md },
  bl: { bottom: 0, left: 0, borderBottomWidth: THICK, borderLeftWidth: THICK, borderBottomLeftRadius: radius.md },
  br: { bottom: 0, right: 0, borderBottomWidth: THICK, borderRightWidth: THICK, borderBottomRightRadius: radius.md },
  caption: { backgroundColor: GLASS, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, overflow: 'hidden' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', gap: 14, paddingHorizontal: layout.screenPadding },
  manual: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: GLASS,
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    paddingHorizontal: 18,
    height: 46,
    borderRadius: radius.pill,
  },
  test: { opacity: 0.85 },
  permHeader: { height: layout.headerHeight, justifyContent: 'center' },
  permBody: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 12 },
  permIcon: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  permText: { maxWidth: 280, marginBottom: 10 },
  permCta: { marginBottom: 2 },
});

const SCAN_MESSAGES: Partial<Record<ScanResult, string>> = {
  already_used: 'Ticket already scanned',
  wrong_event: 'This ticket is for a different event',
  not_yet_valid: 'This ticket is not valid yet',
  expired: 'This ticket has expired',
  revoked: 'This ticket was revoked',
  refunded: 'This ticket was refunded',
  refund_pending: 'A refund is pending for this ticket',
  invalid: 'Invalid ticket',
  not_valid: 'Ticket not valid',
};

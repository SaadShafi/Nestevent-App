import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { API_ENABLED } from '@/api/config';
import { errorMessage } from '@/api/errors';
import { scanningApi } from '@/api/services/scanning';
import type { ScanResult, ScanResultDto } from '@/api/types';
import { AppText, Avatar, BottomSheet, Button, EmptyState, Icon, useToast } from '@/components/ui';
import type { Ticket } from '@/data/types';
import { haptic } from '@/lib/haptics';
import { useTicketsStore } from '@/store';
import { colors, radius } from '@/theme';

import { scanStamp } from '../utils';
import { StatusPill } from './StatusPill';

type Props = {
  visible: boolean;
  onClose: () => void;
  holderName: string;
  holderAvatar?: string;
  tickets: Ticket[];
  /** API mode: the event the tickets belong to — "Scan" posts to POST /events/:id/scan. */
  eventId?: string;
  /** API mode: called with the server's scan result (refresh counts / holder tickets). */
  onRemoteScan?: (result: ScanResultDto) => void;
  /** API mode: the holder's tickets are still loading. */
  loading?: boolean;
};

const SCAN_MESSAGES: Partial<Record<ScanResult, string>> = {
  valid: 'Ticket scanned',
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

/**
 * Post-scan sheet (Figma "QR code" result): holder avatar + name and every ticket they hold
 * for this event, each with a green "Scanned" pill or a white "Scan" action.
 */
export function HolderTicketsSheet({ visible, onClose, holderName, holderAvatar, tickets, eventId, onRemoteScan, loading }: Props) {
  const markScanned = useTicketsStore((s) => s.markScanned);
  const toast = useToast();
  const remote = API_ENABLED && !!eventId;
  /** API mode: tickets the server admitted from this sheet (ticket id → scannedAt), and the one in flight. */
  const [admitted, setAdmitted] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) setAdmitted({});
  }, [visible]);

  const scan = async (t: Ticket) => {
    if (!remote || !eventId) {
      markScanned(t.id);
      haptic.success();
      return;
    }
    setBusyId(t.id);
    try {
      // The server accepts the QR content (`NEST2|…`) or the plain ticket code.
      const r = await scanningApi.scan(eventId, t.qrValue);
      if (r.result === 'valid' || r.result === 'already_used') {
        setAdmitted((m) => ({ ...m, [t.id]: r.ticket?.scannedAt ?? new Date().toISOString() }));
      }
      if (r.result === 'valid') {
        haptic.success();
        toast(r.message ?? SCAN_MESSAGES.valid!, 'success');
      } else {
        haptic.error();
        toast(r.message ?? SCAN_MESSAGES[r.result] ?? 'Invalid ticket', 'error');
      }
      onRemoteScan?.(r);
    } catch (e) {
      haptic.error();
      toast(errorMessage(e, 'Could not scan this ticket'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} scroll closeButton>
      <View style={styles.holder}>
        <Avatar uri={holderAvatar} size={64} ring={colors.primary} />
        <AppText variant="h1" numberOfLines={2} style={styles.name}>
          {holderName}
        </AppText>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.primary} style={styles.loader} />
      ) : tickets.length === 0 ? (
        <EmptyState icon="ticket-outline" title="No tickets" message="This guest has no tickets for this event." />
      ) : (
        tickets.map((ticket) => {
          const t = admitted[ticket.id] ? { ...ticket, scanned: true, scannedAt: admitted[ticket.id] } : ticket;
          return (
          <View key={t.id} style={styles.row}>
            <View style={styles.rowIcon}>
              <Icon name="ticket-outline" size={18} color={colors.primary} />
            </View>
            <View style={styles.flex}>
              <AppText variant="title">
                {t.ticketTypeName}
                {t.qty > 1 ? ` × ${t.qty}` : ''}
              </AppText>
              <AppText variant="caption" secondary>
                {t.scanned ? `Scanned ${scanStamp(t.scannedAt ?? t.purchasedAt)}` : `Scan ${scanStamp(t.purchasedAt)}`}
              </AppText>
            </View>
            {t.scanned ? (
              <StatusPill label="Scanned" tone="success" icon="checkmark" />
            ) : (
              <Button
                title="Scan"
                variant="white"
                size="sm"
                fullWidth={false}
                left={<Icon name="scan-outline" size={14} color={colors.black} />}
                loading={busyId === t.id}
                disabled={!!busyId}
                onPress={() => void scan(t)}
              />
            )}
          </View>
          );
        })
      )}
      <Button title="Done" variant="surface" onPress={onClose} style={styles.done} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  holder: { alignItems: 'center', gap: 12, marginBottom: 20, marginTop: 4 },
  name: { textAlign: 'center', paddingHorizontal: 24 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    marginBottom: 10,
  },
  rowIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  done: { marginTop: 8 },
  loader: { marginVertical: 32 },
});

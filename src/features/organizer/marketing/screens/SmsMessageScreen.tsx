import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { API_ENABLED, errorMessage, toDollars, type SmsPreviewDto } from '@/api';
import { createSmsRemote, SMS_REVIEW_REASON, smsPreview, type SmsAudience } from '@/api/ext/organizerBusiness';
import { AppText, Button, Header, Input, Screen, useToast } from '@/components/ui';
import { formatCurrency } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useOrganizerStore } from '@/store';
import { colors, radius } from '@/theme';

import { formatNumber } from '../../utils';

const PLACEHOLDER = 'Doors open at 10 PM. VIP uses the east entrance.';
const RECIPIENTS = 1005;

/** SMS Blast step 2: compose and send. */
export function SmsMessageScreen() {
  const router = useRouter();
  const toast = useToast();
  const {
    audience = 'Current attendees',
    scope = 'All NightBloom events',
    consent = 'Consented contacts only',
    audienceKey,
    eventId,
  } = useLocalSearchParams<{ audience?: string; scope?: string; consent?: string; audienceKey?: string; eventId?: string }>();
  const addSmsBlast = useOrganizerStore((s) => s.addSmsBlast);
  const [message, setMessage] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | undefined>();

  const preview = message.trim() || PLACEHOLDER;

  // API mode: POST /sms-blasts/preview (debounced) → recipients, segments, cost, balance, daily cap, review rules.
  const target: SmsAudience = { scope: eventId ? 'event' : 'all', eventId: eventId || undefined, audience: (audienceKey as SmsAudience['audience']) ?? 'current' };
  const [quote, setQuote] = useState<SmsPreviewDto | null>(null);
  const [quoteError, setQuoteError] = useState<string>();
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (!API_ENABLED) return;
    const t = setTimeout(() => {
      smsPreview(target, message.trim()).then(
        (q) => {
          setQuote(q);
          setQuoteError(undefined);
        },
        (e) => setQuoteError(errorMessage(e, 'Could not preview this campaign')),
      );
    }, 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message, eventId, audienceKey]);

  const recipients = API_ENABLED ? (quote?.recipients ?? 0) : RECIPIENTS;
  const blocker = !quote
    ? undefined
    : quote.senderBlocked
      ? 'SMS sending is blocked for your organization. Contact support.'
      : quote.recipients === 0
        ? 'No consenting contacts in this audience.'
        : !quote.sufficientBalance
          ? (quote.topUpHint ?? `Your marketing balance (${formatCurrency(toDollars(quote.marketingBalance), { decimals: 2 })}) is too low. Top up your wallet.`)
          : !quote.withinDailyCap
            ? 'This campaign is over today’s SMS limit. Try a smaller audience or send tomorrow.'
            : undefined;

  // X4: `topUpAmount` (cents) is the shortfall; prefill the deposit with it.
  const topUp =
    quote && !quote.sufficientBalance && quote.topUpAmount
      ? () => router.push({ pathname: '/organizer/wallet/deposit', params: { amount: String(toDollars(quote.topUpAmount)) } })
      : undefined;

  const sendRemote = async (text: string) => {
    setSending(true);
    try {
      const blast = await createSmsRemote(target, text, name.trim());
      haptic.success();
      toast(
        blast.status === 'pending' ? 'Campaign submitted — it will be sent after review' : `SMS sending to ${formatNumber(blast.recipients)} contacts`,
        'success',
      );
      router.dismissTo('/organizer/marketing/sms');
    } catch (e) {
      // 409 INSUFFICIENT_MARKETING_BALANCE / SMS_DAILY_CAP, 403 SMS_SENDER_BLOCKED, 422 NO_RECIPIENTS.
      haptic.error();
      toast(errorMessage(e, 'Could not send the campaign'), 'error');
    } finally {
      setSending(false);
    }
  };

  const send = () => {
    const text = message.trim();
    if (!text) {
      setError('Write a message first');
      haptic.error();
      return;
    }
    if (API_ENABLED) {
      if (blocker) {
        haptic.error();
        toast(blocker, 'error', topUp ? { label: 'Top up', onPress: topUp } : undefined);
        return;
      }
      void sendRemote(text);
      return;
    }
    const title = text.length > 42 ? `${text.slice(0, 42).trim()}…` : text;
    addSmsBlast({ title, message: text, audience, scope, consentFilter: consent, recipients: RECIPIENTS });
    haptic.success();
    toast(`SMS sent to ${formatNumber(RECIPIENTS)} contacts`, 'success');
    router.dismissTo('/organizer/marketing/sms');
  };

  return (
    <Screen
      scroll
      keyboard
      footer={<Button title={quote?.requiresReview ? 'Submit for review' : 'Send SMS'} variant="white" loading={sending} onPress={send} />}>
      <Header title="SMS Blast Message" />
      <View style={styles.row}>
        <InfoCard title="Recipients" value={API_ENABLED && !quote ? 'Counting…' : `${formatNumber(recipients)} consented contacts`} />
        <InfoCard title="Message" value={preview} />
        <InfoCard
          title={API_ENABLED ? 'Cost' : 'Delivery'}
          value={
            API_ENABLED
              ? quote
                ? `${formatCurrency(toDollars(quote.expectedSpend), { decimals: 2 })} · ${quote.totalSegments} segments`
                : '—'
              : 'SMS provider'
          }
        />
      </View>
      {API_ENABLED && (quote || quoteError) ? (
        <View style={styles.notes}>
          {quoteError ? (
            <AppText variant="caption" color={colors.danger}>
              {quoteError}
            </AppText>
          ) : null}
          {quote ? (
            <AppText variant="caption" secondary>
              {audience} · {scope} · Marketing balance {formatCurrency(toDollars(quote.marketingBalance), { decimals: 2 })}
              {quote.excludedNoConsent ? ` · ${formatNumber(quote.excludedNoConsent)} without consent excluded` : ''}
            </AppText>
          ) : null}
          {quote?.requiresReview ? (
            <AppText variant="caption" color={colors.warning}>
              Needs review before sending: {quote.reviewReasons.map((r) => SMS_REVIEW_REASON[r] ?? r).join(', ')}
            </AppText>
          ) : null}
          {blocker ? (
            <AppText variant="caption" color={colors.danger}>
              {blocker}
            </AppText>
          ) : null}
          {topUp ? <Button title={`Top up ${formatCurrency(toDollars(quote?.topUpAmount), { decimals: 2 })}`} variant="surface" size="sm" fullWidth={false} onPress={topUp} /> : null}
        </View>
      ) : null}
      {API_ENABLED ? (
        <Input outlined label="Campaign name (optional)" placeholder="E.g. Doors open reminder" value={name} onChangeText={setName} maxLength={80} />
      ) : null}
      <Input
        outlined
        multiline
        label="Message"
        placeholder={PLACEHOLDER}
        value={message}
        onChangeText={(t) => {
          setMessage(t);
          if (error) setError(undefined);
        }}
        maxLength={320}
        error={error}
      />
    </Screen>
  );
}

function InfoCard({ title, value }: { title: string; value: string }) {
  return (
    <View style={styles.info}>
      <AppText variant="h3" numberOfLines={1}>
        {title}
      </AppText>
      <AppText variant="caption" secondary numberOfLines={2}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  notes: { gap: 6, marginTop: -8, marginBottom: 16 },
  info: {
    flex: 1,
    minHeight: 84,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: '#2C2C3A',
    borderRadius: radius.md,
    padding: 12,
    gap: 4,
  },
});

import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { errorMessage } from '@/api';
import { VERIFICATION_LABEL, verificationApi, type VerificationDto } from '@/api/ext/organizerBusiness';
import { pickImages } from '@/components/PhotoPicker';
import { AppText, BottomSheet, Button, Icon, Input, useToast } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { colors, radius } from '@/theme';

/**
 * Optional "Verified" badge (API mode only): status, checklist and a sheet to send the business details and
 * documents for review. Never blocks anything — an unverified organization works normally.
 */
export function VerificationCard({ orgId, canEdit }: { orgId: string; canEdit: boolean }) {
  const toast = useToast();
  const [data, setData] = useState<VerificationDto | null>(null);
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'save' | 'submit' | 'ownerId' | 'registration' | null>(null);
  const [businessName, setBusinessName] = useState('');
  const [website, setWebsite] = useState('');

  const load = useCallback(async () => {
    try {
      const v = await verificationApi.get(orgId);
      setData(v);
      setBusinessName(v.businessName ?? '');
      setWebsite(v.website ?? '');
      setError(undefined);
    } catch (e) {
      setError(errorMessage(e, 'Could not load verification status'));
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (kind: NonNullable<typeof busy>, fn: () => Promise<VerificationDto>, success: string) => {
    setBusy(kind);
    try {
      setData(await fn());
      haptic.success();
      toast(success, 'success');
    } catch (e) {
      haptic.error();
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const upload = (kind: 'ownerId' | 'registration') =>
    run(
      kind,
      async () => {
        const [uri] = await pickImages();
        if (!uri) return data ?? verificationApi.get(orgId);
        const key = await verificationApi.uploadDocument(uri);
        return verificationApi.save(orgId, kind === 'ownerId' ? { ownerIdDocumentKey: key } : { businessRegistrationKey: key });
      },
      'Document uploaded',
    );

  if (error && !data) {
    return (
      <AppText variant="caption" secondary style={styles.error}>
        {error}
      </AppText>
    );
  }
  if (!data) return null;

  const pending = data.status === 'pending';
  const approved = data.status === 'approved';

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Icon name={approved ? 'checkmark-circle' : pending ? 'time-outline' : 'shield-checkmark-outline'} size={22} color={approved ? colors.success : colors.primary} />
        <View style={styles.flex}>
          <AppText variant="title">{VERIFICATION_LABEL[data.status] ?? data.status}</AppText>
          <AppText variant="caption" secondary>
            {approved ? 'Your organization shows the Verified badge.' : pending ? 'Nest is reviewing your details.' : 'Optional — adds the Verified badge to your organization.'}
          </AppText>
          {data.note ? (
            <AppText variant="caption" color={colors.warning}>
              {data.note}
            </AppText>
          ) : null}
        </View>
        {canEdit && !approved && !pending ? <Button title="Get verified" size="sm" variant="white" fullWidth={false} onPress={() => setOpen(true)} /> : null}
      </View>

      <BottomSheet visible={open} onClose={() => setOpen(false)} title="Verified badge" scroll>
        <Input outlined label="Legal business name" placeholder="NightBloom LLC" value={businessName} onChangeText={setBusinessName} />
        <Input outlined label="Website" placeholder="https://nightbloom.com" value={website} onChangeText={setWebsite} autoCapitalize="none" keyboardType="url" />
        <Button
          title="Save details"
          variant="surface"
          loading={busy === 'save'}
          onPress={() => run('save', () => verificationApi.save(orgId, { businessName: businessName.trim() || undefined, website: website.trim() || undefined }), 'Details saved')}
          style={styles.gap}
        />
        <DocRow label="Owner ID document" done={data.ownerIdDocumentUploaded} loading={busy === 'ownerId'} onPress={() => upload('ownerId')} />
        <DocRow label="Business registration" done={data.businessRegistrationUploaded} loading={busy === 'registration'} onPress={() => upload('registration')} />
        {data.checklist.map((c) => (
          <View key={c.key} style={styles.check}>
            <Icon name={c.done ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={c.done ? colors.success : colors.textMuted} />
            <AppText variant="caption" secondary>
              {c.label}
              {c.required ? '' : ' (optional)'}
            </AppText>
          </View>
        ))}
        <Button
          title="Submit for review"
          variant="white"
          disabled={!data.canSubmit}
          loading={busy === 'submit'}
          onPress={() =>
            run('submit', () => verificationApi.submit(orgId), 'Submitted for review').then(() => setOpen(false))
          }
          style={styles.submit}
        />
      </BottomSheet>
    </View>
  );
}

function DocRow({ label, done, loading, onPress }: { label: string; done: boolean; loading: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={loading} style={({ pressed }) => [styles.doc, pressed && styles.pressed]}>
      <Icon name={done ? 'document-text' : 'cloud-upload-outline'} size={20} color={done ? colors.success : colors.primary} />
      <AppText variant="bodyMedium" style={styles.flex}>
        {label}
      </AppText>
      <AppText variant="caption" secondary>
        {loading ? 'Uploading…' : done ? 'Uploaded · Replace' : 'Upload'}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.85 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, marginTop: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  error: { marginTop: 12 },
  gap: { marginBottom: 12 },
  doc: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surface, borderRadius: radius.md, padding: 14, marginBottom: 10 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  submit: { marginTop: 12 },
});

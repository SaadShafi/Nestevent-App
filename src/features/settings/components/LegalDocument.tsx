import { useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText, Button, EmptyState, Header, Screen, useToast } from '@/components/ui';
import { LEGAL_SECTIONS } from '@/data/mock';
import { haptic } from '@/lib/haptics';

type Props = {
  /** Header title (e.g. "Terms & Condition") */
  headerTitle: string;
  /** Display heading (e.g. "Our Terms and Conditions") */
  title: string;
  sections?: { heading: string; body: string }[];
  /** API mode: `loading` → spinner, `unavailable` → "not published" state instead of the bundled sample text. */
  status?: 'mock' | 'loading' | 'ready' | 'unavailable';
  /** Override the default Accept / Decline behaviour (e.g. the server terms gate). */
  onAccept?: () => void | Promise<void>;
  onDecline?: () => void | Promise<void>;
  busy?: boolean;
};

/** Shared Terms & Conditions / Privacy Policy page with Decline / Accept footer. */
export function LegalDocument({ headerTitle, title, sections: given, status = 'mock', onAccept, onDecline, busy }: Props) {
  const sections = given ?? (status === 'mock' ? LEGAL_SECTIONS : []);
  const router = useRouter();
  const toast = useToast();

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const decline = () => {
    haptic.selection();
    if (onDecline) return void onDecline();
    goBack();
  };
  const accept = () => {
    haptic.success();
    if (onAccept) return void onAccept();
    toast('Thanks for accepting', 'success');
    goBack();
  };

  return (
    <Screen
      scroll
      footer={
        <View style={styles.footer}>
          <Button title="Decline" variant="danger" onPress={decline} style={styles.btn} />
          <Button title="Accept" variant="success" onPress={accept} loading={busy} style={styles.btn} />
        </View>
      }>
      <Header title={headerTitle} />
      <AppText variant="h1" style={styles.title}>
        {title}
      </AppText>
      {status === 'loading' && !sections.length ? <ActivityIndicator style={styles.loading} /> : null}
      {status === 'unavailable' && !sections.length ? (
        <EmptyState icon="document-text-outline" title="Not available right now" message="This page couldn't be loaded. Please try again later." />
      ) : null}
      {sections.map((s, i) => (
        <View key={`${i}-${s.heading}`} style={styles.section}>
          {s.heading ? (
            <AppText variant="h3" style={styles.heading}>
              {s.heading}
            </AppText>
          ) : null}
          <AppText secondary style={styles.body}>
            {s.body}
          </AppText>
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: 4, marginBottom: 16 },
  loading: { paddingVertical: 32 },
  section: { marginBottom: 22 },
  heading: { marginBottom: 6 },
  body: { lineHeight: 22 },
  footer: { flexDirection: 'row', gap: 12 },
  btn: { flex: 1 },
});

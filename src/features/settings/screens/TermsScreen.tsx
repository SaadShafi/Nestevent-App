import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { useToast } from '@/components/ui';
import { API_ENABLED, authApi, completeAuthStep, contentApi, errorMessage, isApiError, nextAuthRoute } from '@/api';
import { useAuthStore } from '@/store';

import { LegalDocument } from '../components/LegalDocument';

/**
 * Terms & Conditions. With `?gate=1` it is the AUTH-06 acceptance gate shown after sign-in when the server
 * reports `termsAcceptanceRequired`: Accept → POST /auth/terms/accept, Decline → signs the user out.
 */
export function TermsScreen() {
  const router = useRouter();
  const toast = useToast();
  const { gate, version, next } = useLocalSearchParams<{ gate?: string; version?: string; next?: string }>();
  const signOut = useAuthStore((s) => s.signOut);
  const [sections, setSections] = useState<{ heading: string; body: string }[] | undefined>();
  const [serverVersion, setServerVersion] = useState<number | null>(version ? Number(version) : null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!API_ENABLED) return;
    contentApi
      .get('terms')
      .then((c) => {
        setServerVersion((v) => v ?? c.version);
        const items = c.items?.map((i) => ({ heading: i.title ?? i.question ?? '', body: i.body ?? i.answer ?? '' }));
        setSections(items?.length ? items : [{ heading: c.title, body: c.body ?? '' }]);
      })
      .catch(() => undefined);
  }, []);

  if (!gate || !API_ENABLED) return <LegalDocument headerTitle="Terms & Condition" title="Our Terms and Conditions" sections={sections} />;

  const accept = async () => {
    setBusy(true);
    try {
      const v = serverVersion ?? (await authApi.terms()).currentVersion;
      if (v != null) {
        try {
          await authApi.acceptTerms(v);
        } catch (e) {
          // A newer version was published while the user was reading — accept that one.
          const current = isApiError(e) && e.code === 'TERMS_VERSION_MISMATCH' ? Number((e.details as { currentVersion?: number })?.currentVersion) : NaN;
          if (!Number.isFinite(current)) throw e;
          await authApi.acceptTerms(current);
        }
      }
      completeAuthStep('terms');
      router.replace(nextAuthRoute(next ?? '/') as never);
    } catch (e) {
      toast(errorMessage(e, 'Could not accept the terms'), 'error');
    } finally {
      setBusy(false);
    }
  };
  const decline = async () => {
    await authApi.declineTerms().catch(() => undefined);
    signOut();
    router.replace('/(auth)/login');
  };

  return (
    <LegalDocument headerTitle="Terms & Condition" title="Our Terms and Conditions" sections={sections} onAccept={accept} onDecline={decline} busy={busy} />
  );
}

export default TermsScreen;

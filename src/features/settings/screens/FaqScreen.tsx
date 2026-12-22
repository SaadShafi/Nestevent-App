import { useState } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';

import { EmptyState, Header, Screen } from '@/components/ui';
import { FAQS } from '@/data/mock';

import { FaqItem } from '../components/FaqItem';
import { useServerContent } from '../useServerContent';

/** FAQ accordion; the first item is open by default. API mode: GET /content/faq (admin-managed). */
export function FaqScreen() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const { status, sections } = useServerContent('faq');
  const faqs = status === 'mock' ? FAQS : (sections ?? []).map((s) => ({ q: s.heading, a: s.body }));
  return (
    <Screen scroll>
      <Header title="FAQ's" />
      {status === 'loading' ? <ActivityIndicator style={styles.loading} /> : null}
      {status === 'unavailable' || (status === 'ready' && !faqs.length) ? (
        <EmptyState icon="help-circle-outline" title="No FAQs yet" message="Questions and answers will appear here soon." />
      ) : null}
      {faqs.map((f, i) => (
        <FaqItem key={`${i}-${f.q}`} question={f.q} answer={f.a} open={openIndex === i} onToggle={() => setOpenIndex(openIndex === i ? null : i)} />
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({ loading: { paddingVertical: 32 } });

export default FaqScreen;

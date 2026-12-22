import { LegalDocument } from '../components/LegalDocument';
import { useServerContent } from '../useServerContent';

/** Privacy Policy: GET /content/privacy in API mode, bundled copy in mock mode. */
export function PrivacyScreen() {
  const { status, sections, content } = useServerContent('privacy');
  return <LegalDocument headerTitle="Our Privacy Policy" title={content?.title ?? 'Our Privacy Policy'} sections={sections} status={status} />;
}

export default PrivacyScreen;

import { LegalPage } from '@/components/legal/LegalPage';
import { getMessages } from '@/i18n/dictionaries';
import { pageMetadata } from '@/i18n/metadata';

export const generateMetadata = () => pageMetadata('refunds', (t) => t.legal.refunds.title);

export default async function Page() {
  const t = await getMessages();
  return <LegalPage t={t.legal} doc={t.legal.refunds} />;
}

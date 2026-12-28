import { AccountPage } from '@/components/site/AccountPage';
import { currentLocale } from '@/i18n/dictionaries';
import { Approval } from './Approval';

export const metadata = { robots: { index: false, follow: false }, referrer: 'no-referrer' as const };

export default async function Page() {
  const locale = await currentLocale();
  return (
    <AccountPage title={locale === 'sv' ? 'Logga in på stationen' : 'Sign in at the station'}>
      <Approval sv={locale === 'sv'} />
    </AccountPage>
  );
}

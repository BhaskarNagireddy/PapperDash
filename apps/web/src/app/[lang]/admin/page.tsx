import { AdminDemand } from '@/components/admin/AdminDemand';
import { AdminOrders } from '@/components/admin/AdminOrders';
import { currentLocale, getMessages } from '@/i18n/dictionaries';
import { pageMetadata } from '@/i18n/metadata';

export const generateMetadata = () => pageMetadata('admin', (t) => t.admin.title, { index: false });

export default async function Page() {
  const [locale, t] = await Promise.all([currentLocale(), getMessages()]);
  return (
    <div className="page">
      <div style={{ display: 'grid', gap: 'var(--space-4)', paddingBlock: 'var(--space-8)' }}>
        <h1 className="title">{t.admin.title}</h1>
        <p className="muted">{t.admin.intro}</p>
        <AdminDemand t={t.admin} />
        <AdminOrders locale={locale} t={t.admin} />
      </div>
    </div>
  );
}

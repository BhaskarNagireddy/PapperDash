import { TestModeDemo } from '@/components/demo/TestModeDemo';
import { currentLocale } from '@/i18n/dictionaries';

export const metadata = { robots: { index: false, follow: false } };

export default async function Page() {
  const locale = await currentLocale();
  return (
    <div className="page">
      <div style={{ display: 'grid', gap: 'var(--space-4)', maxWidth: '44rem', marginInline: 'auto', paddingBlock: 'var(--space-8)' }}>
        <h1 className="title">{locale === 'sv' ? 'PapperDash testdemo' : 'PapperDash test-mode demo'}</h1>
        <TestModeDemo locale={locale} />
      </div>
    </div>
  );
}

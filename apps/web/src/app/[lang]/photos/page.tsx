import { PhotoFlow } from '@/components/photos/PhotoFlow';
import { currentLocale, getMessages } from '@/i18n/dictionaries';
import { pageMetadata } from '@/i18n/metadata';

export const generateMetadata = () => pageMetadata('photos', (t) => t.photos.title, { index: false });

export default async function Page() {
  const [locale, t] = await Promise.all([currentLocale(), getMessages()]);
  return (
    <div className="page">
      <div style={{ display: 'grid', gap: 'var(--space-4)', maxWidth: '44rem', marginInline: 'auto', paddingBlock: 'var(--space-8)' }}>
        <h1 className="title">{t.photos.title}</h1>
        <p>{t.photos.intro}</p>
        <PhotoFlow locale={locale} t={{ photos: t.photos, rejections: t.rejections, errors: t.errors, form: t.form }} />
      </div>
    </div>
  );
}

import type { Metadata, Viewport } from 'next';
import { LOCALES } from '@papperdash/contracts';
import { SiteFooter } from '@/components/site/SiteFooter';
import { ScrollToTop } from '@/components/site/ScrollToTop';
import { SiteHeader } from '@/components/site/SiteHeader';
import { currentLocale, getMessages } from '@/i18n/dictionaries';
import { hanken, jetbrainsMono } from '../fonts';
import '../globals.css';

export const dynamicParams = false;
export const generateStaticParams = () => LOCALES.map((lang) => ({ lang }));

export const viewport: Viewport = { themeColor: '#f6f4ef', width: 'device-width', initialScale: 1 };

export async function generateMetadata(): Promise<Metadata> {
  const [locale, t] = await Promise.all([currentLocale(), getMessages()]);
  return {
    title: t.meta.title,
    description: t.meta.description,
    metadataBase: new URL(process.env.PUBLIC_WEB_URL ?? 'https://papperdash.se'),
    openGraph: { title: t.meta.title, description: t.meta.description, url: `/${locale}`, siteName: 'PapperDash', locale: locale === 'sv' ? 'sv_SE' : 'en_GB', type: 'website' },
    twitter: { card: 'summary', title: t.meta.title, description: t.meta.description },
    alternates: { canonical: `/${locale}`, languages: Object.fromEntries(LOCALES.map((l) => [l, `/${l}`])) },
  };
}

export default async function RootLayout({ children }: LayoutProps<'/[lang]'>) {
  const [locale, t] = await Promise.all([currentLocale(), getMessages()]);
  return (
    <html lang={locale} className={`${hanken.variable} ${jetbrainsMono.variable}`}>
      <body>
        <a href="#main" className="skip-link">
          {t.site.skipToContent}
        </a>
        <ScrollToTop />
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}

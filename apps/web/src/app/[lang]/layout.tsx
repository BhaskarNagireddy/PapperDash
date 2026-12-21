import type { Metadata, Viewport } from 'next';
import { LOCALES } from '@papperdash/contracts';
import { SiteFooter } from '@/components/site/SiteFooter';
import { ScrollToTop } from '@/components/site/ScrollToTop';
import { SiteHeader } from '@/components/site/SiteHeader';
import { Analytics } from '@/components/site/Analytics';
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
    keywords: t.meta.keywords.split(', '),
    robots: { index: true, follow: true },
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
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'Organization',
              name: 'PapperDash',
              url: 'https://papperdash.se',
              description: t.meta.description,
              areaServed: [
                { '@type': 'City', name: 'Lund' },
                { '@type': 'City', name: 'Malmö' },
              ],
              makesOffer: [
                { '@type': 'Offer', itemOffered: { '@type': 'Service', name: locale === 'sv' ? 'Utskrift av dokument' : 'Document printing' } },
                { '@type': 'Offer', itemOffered: { '@type': 'Service', name: locale === 'sv' ? 'Fotoutskrifter' : 'Photo prints' } },
              ],
            }),
          }}
        />
        <a href="#main" className="skip-link">
          {t.site.skipToContent}
        </a>
        <ScrollToTop />
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
        <Analytics consentText={t.meta.analyticsConsent} acceptLabel={t.meta.analyticsAccept} declineLabel={t.meta.analyticsDecline} />
      </body>
    </html>
  );
}

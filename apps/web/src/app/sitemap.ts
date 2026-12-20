import type { MetadataRoute } from 'next';

const base = process.env.PUBLIC_WEB_URL ?? 'https://papperdash.se';
const PATHS = ['', 'print', 'photos', 'waitlist', 'privacy', 'terms', 'refunds'];

/** Swedish and English public pages with language alternates for Search Console. */
export default function sitemap(): MetadataRoute.Sitemap {
  return PATHS.flatMap((path) =>
    (['sv', 'en'] as const).map((lang) => ({
      url: `${base}/${lang}${path ? `/${path}` : ''}`,
      alternates: { languages: { sv: `${base}/sv${path ? `/${path}` : ''}`, en: `${base}/en${path ? `/${path}` : ''}` } },
    })),
  );
}

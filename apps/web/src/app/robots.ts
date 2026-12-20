import type { MetadataRoute } from 'next';

const base = process.env.PUBLIC_WEB_URL ?? 'https://papperdash.se';

/** Public pages indexable; account, admin, demo and order routes never are. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/sv/admin', '/en/admin', '/sv/demo', '/en/demo', '/sv/account', '/en/account', '/sv/orders', '/en/orders', '/sv/waitlist/leave', '/en/waitlist/leave'] }],
    sitemap: `${base}/sitemap.xml`,
  };
}

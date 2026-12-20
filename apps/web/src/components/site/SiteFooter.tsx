import Link from 'next/link';
import { currentLocale, getMessages } from '@/i18n/dictionaries';
import styles from './site.module.css';

export async function SiteFooter() {
  const [locale, t] = await Promise.all([currentLocale(), getMessages()]);
  const legal = [
    { href: `/${locale}/privacy`, label: t.site.privacy },
    { href: `/${locale}/terms`, label: t.site.terms },
    { href: `/${locale}/refunds`, label: t.site.refunds },
  ];
  return (
    <footer className={styles.footer}>
      <div className={`page small muted ${styles.footerInner}`}>
        <div>
          <p>{t.site.footerTagline}</p>
          <p>{t.site.footerCity}</p>
        </div>
        <nav aria-label={t.site.footerLegal} className={styles.footerNav}>
          {legal.map((link) => (
            <Link key={link.href} href={link.href} className={styles.footerLink}>
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}

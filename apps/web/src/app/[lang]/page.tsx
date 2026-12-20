import { ButtonLink } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { currentLocale, getMessages } from '@/i18n/dictionaries';
import styles from './home.module.css';

const STEPS = ['upload', 'configure', 'pay', 'collect'] as const;

export default async function HomePage() {
  const [locale, t] = await Promise.all([currentLocale(), getMessages()]);
  return (
    <div className="page">
      <section className={styles.hero} aria-labelledby="hero-title">
        <div className={styles.heroCopy}>
          <p className={styles.eyebrow}><span aria-hidden="true" />{t.home.eyebrow}</p>
          <h1 id="hero-title" className={styles.heroTitle}>
            {t.home.heroTitle} <span>{t.home.heroAccent}</span>
          </h1>
          <p className={styles.heroBody}>{t.home.heroBody}</p>
          <div className={styles.ctas}>
            <ButtonLink href={`/${locale}/waitlist`}>{t.home.waitlistCta}</ButtonLink>
            <ButtonLink href={`/${locale}/signup`} variant="secondary">{t.home.signupCta}</ButtonLink>
          </div>
          <p className={styles.soon}>{t.home.comingSoon}</p>
          <ul className={styles.trust}>
            {t.home.trust.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>

        <div className={styles.stage} aria-hidden="true">
          <div className={styles.glow} />
          <div className={styles.phone}>
            <div className={styles.phoneBar}><i /><i /><i /></div>
            <div className={styles.previewDoc}>
              <span className={styles.previewLabel}>{t.home.previewDoc}</span>
              <div className={styles.docLines}><i /><i /><i /><i /></div>
              <strong>10 kr</strong>
            </div>
            <div className={styles.previewPhoto}>
              <div className={styles.photoArt}><i /></div>
              <span>{t.home.previewPhoto}</span><strong>49 kr</strong>
            </div>
            <div className={styles.previewLocker}>
              <div className={styles.qr}><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
              <span>{t.home.previewLocker}</span>
            </div>
          </div>
          <div className={`${styles.floatCard} ${styles.floatA}`}>PDF · Word · Photo</div>
          <div className={`${styles.floatCard} ${styles.floatB}`}>QR</div>
        </div>
      </section>

      <section className={styles.products} aria-labelledby="products-title">
        <div className={styles.sectionHead}>
          <h2 id="products-title" className={styles.sectionTitle}>{t.home.productsTitle}</h2>
          <p className="muted">{t.home.productsBody}</p>
        </div>
        <div className={styles.productGrid}>
          <Card className={`${styles.product} ${styles.productDoc}`}>
            <div className={styles.productVisual} aria-hidden="true"><div className={styles.sheet}><i /><i /><i /></div></div>
            <h3>{t.home.documentTitle}</h3><p className="muted">{t.home.documentBody}</p>
            <strong>{t.home.documentPrice}</strong>
          </Card>
          <Card className={`${styles.product} ${styles.productPhoto}`}>
            <div className={styles.productVisual} aria-hidden="true"><div className={styles.photoStack}><i /><i /></div></div>
            <h3>{t.home.photoTitle}</h3><p className="muted">{t.home.photoBody}</p>
            <strong>{t.home.photoPrice}</strong>
          </Card>
        </div>
      </section>

      <section className={styles.how} aria-labelledby="how-title">
        <h2 id="how-title" className={styles.sectionTitle}>{t.home.howTitle}</h2>
        <ol className={styles.steps}>
          {STEPS.map((key, i) => (
            <li key={key}>
              <Card className={styles.step}>
                <span className={styles.stepNumber} aria-hidden="true">{i + 1}</span>
                <h3 className="heading">{t.home.steps[key].title}</h3>
                <p className="muted">{t.home.steps[key].body}</p>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <section className={styles.privacyBand} aria-labelledby="privacy-title">
        <div>
          <h2 id="privacy-title">{t.home.lockerTitle}</h2>
          <p>{t.home.lockerBody}</p>
          <p className={styles.privacyNote}>{t.home.privacyNote}</p>
        </div>
        <div className={styles.lockerVisual} aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
      </section>

      <section className={styles.finalCta}>
        <h2>{t.home.finalTitle}</h2>
        <ButtonLink href={`/${locale}/waitlist`}>{t.home.waitlistCta}</ButtonLink>
      </section>
    </div>
  );
}

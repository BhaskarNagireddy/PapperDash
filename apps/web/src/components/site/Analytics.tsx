'use client';

import { useEffect, useState } from 'react';
import styles from './site.module.css';

/**
 * Google Analytics 4, loaded only when NEXT_PUBLIC_GA_MEASUREMENT_ID is set in
 * Netlify AND the visitor accepts. No ID or no consent = no tracking script,
 * no cookies. Search Console needs no script (domain already verified).
 */
const GA_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
const CONSENT_KEY = 'pd:analytics-consent';

export function Analytics({ consentText, acceptLabel, declineLabel }: { consentText: string; acceptLabel: string; declineLabel: string }) {
  const [choice, setChoice] = useState<'pending' | 'accepted' | 'declined'>('pending');

  useEffect(() => {
    if (!GA_ID) return;
    const saved = window.localStorage.getItem(CONSENT_KEY);
    if (saved === 'accepted' || saved === 'declined') setChoice(saved);
  }, []);

  useEffect(() => {
    if (!GA_ID || choice !== 'accepted') return;
    const script = document.createElement('script');
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
    document.head.appendChild(script);
    const w = window as unknown as { dataLayer: unknown[]; gtag: (...args: unknown[]) => void };
    w.dataLayer = w.dataLayer ?? [];
    w.gtag = (...args: unknown[]) => w.dataLayer.push(args);
    w.gtag('js', new Date());
    w.gtag('config', GA_ID, { anonymize_ip: true });
    return () => script.remove();
  }, [choice]);

  if (!GA_ID || choice !== 'pending') return null;
  const decide = (value: 'accepted' | 'declined') => {
    window.localStorage.setItem(CONSENT_KEY, value);
    setChoice(value);
  };
  return (
    <div className={styles.consentBanner} role="region" aria-label={consentText}>
      <p>{consentText}</p>
      <div>
        <button type="button" onClick={() => decide('accepted')}>{acceptLabel}</button>
        <button type="button" onClick={() => decide('declined')}>{declineLabel}</button>
      </div>
    </div>
  );
}

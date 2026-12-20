'use client';

import type { WaitlistDemand } from '@papperdash/contracts';
import { useEffect, useState } from 'react';
import type { Messages } from '@/i18n/en';
import { api } from '@/lib/api';
import { fill } from '@/lib/errors';
import styles from './admin.module.css';

type T = Messages['admin'];

/** Waitlist demand dashboard: aggregate survey counts from the role-gated endpoint. */
export function AdminDemand({ t }: { t: T }) {
  const [demand, setDemand] = useState<WaitlistDemand | null>(null);
  useEffect(() => {
    let live = true;
    api<WaitlistDemand>('/admin/waitlist/demand').then((d) => { if (live) setDemand(d); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (!demand) return null;
  const rows = (title: string, entries: [string, number][]) => (
    <div>
      <h3 className="heading">{title}</h3>
      <ul>{entries.map(([k, n]) => <li key={k}>{k}: {n}</li>)}</ul>
    </div>
  );
  return (
    <section className={styles.panel} aria-label={t.demandTitle}>
      <h2 className="heading">{t.demandTitle}</h2>
      <p className="muted">{t.demandIntro}</p>
      <p>{fill(t.demandTotal, { count: String(demand.total), surveyed: String(demand.surveyed) })}</p>
      {demand.surveyed === 0 ? <p className="muted">{t.demandEmpty}</p> : (
        <div style={{ display: 'grid', gap: 'var(--space-4)', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))' }}>
          {rows(t.demandInterest, Object.entries(demand.interest))}
          {rows(t.demandFrequency, Object.entries(demand.frequency))}
          {rows(t.demandFulfilment, Object.entries(demand.fulfilment))}
          {rows(t.demandCities, demand.cities.map((c) => [c.city, c.count]))}
          {rows(t.demandAreas, demand.postcodeAreas.map((a) => [a.area, a.count]))}
        </div>
      )}
    </section>
  );
}

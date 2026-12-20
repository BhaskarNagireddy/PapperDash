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
  const [token, setToken] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let live = true;
    api<WaitlistDemand>('/admin/waitlist/demand').then((d) => { if (live) setDemand(d); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const loadWithToken = async () => {
    const r = await fetch('/v1/admin/waitlist/demand', { headers: { 'x-admin-token': token } });
    if (r.ok) setDemand(await r.json()); else setMsg((await r.json().catch(() => ({}))).message ?? 'Admin token required.');
  };
  const download = async (format: string) => {
    const r = await fetch(`/v1/admin/waitlist/export?format=${format}`, { headers: { 'x-admin-token': token } });
    if (!r.ok) { setMsg((await r.json().catch(() => ({}))).message ?? 'Export failed.'); return; }
    const url = URL.createObjectURL(await r.blob()); const a = document.createElement('a');
    a.href = url; a.download = format === 'demand' ? 'papperdash-demand.csv' : 'papperdash-waitlist.csv'; a.click(); URL.revokeObjectURL(url);
  };
  if (!demand) return (
    <section className={styles.panel} aria-label={t.demandTitle}>
      <h2 className="heading">{t.demandTitle}</h2>
      <p className="muted">Live waitlist storage (Netlify) — enter the admin token to view demand and export CSV/Excel for investors.</p>
      <label>Admin token <input style={{minHeight:48,padding:"0 1rem"}} type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" /></label>
      <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <button style={{minHeight:48,padding:"0 1rem"}} type="button" onClick={() => void loadWithToken()}>View demand</button>
        <button style={{minHeight:48,padding:"0 1rem"}} type="button" onClick={() => void download('entries')}>Export waitlist CSV/Excel</button>
        <button style={{minHeight:48,padding:"0 1rem"}} type="button" onClick={() => void download('demand')}>Export demand CSV/Excel</button>
      </div>
      {msg ? <p role="alert">{msg}</p> : null}
    </section>
  );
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
      <label>Admin token <input style={{minHeight:48,padding:"0 1rem"}} type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" /></label>
      <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <button style={{minHeight:48,padding:"0 1rem"}} type="button" onClick={() => void download('entries')}>Export waitlist CSV/Excel</button>
        <button style={{minHeight:48,padding:"0 1rem"}} type="button" onClick={() => void download('demand')}>Export demand CSV/Excel</button>
      </div>
      {msg ? <p role="alert">{msg}</p> : null}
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

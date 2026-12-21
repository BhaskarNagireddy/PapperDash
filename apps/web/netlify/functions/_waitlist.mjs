import { createHash, randomBytes } from 'node:crypto';
import { getStore } from '@netlify/blobs';

// Live waitlist storage: Netlify Blobs store "papperdash-waitlist".
// One blob per entry (entry/<sha256(email)>.json) so concurrent signups during
// promotion cannot overwrite each other. The original entries.json array is
// still read (legacy) and merged, de-duplicated by email, newest wins.
export const store = () => getStore({ name: 'papperdash-waitlist', consistency: 'strong' });
export const sha256 = (v) => createHash('sha256').update(String(v)).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
const entryKey = (email) => `entry/${sha256(email)}.json`;

export async function readEntries() {
  const s = store();
  const byEmail = new Map();
  const legacy = await s.get('entries.json', { type: 'json' }).catch(() => null);
  if (Array.isArray(legacy)) for (const e of legacy) if (e?.email) byEmail.set(e.email, e);
  const { blobs } = await s.list({ prefix: 'entry/' });
  const entries = await Promise.all(blobs.map((b) => s.get(b.key, { type: 'json' }).catch(() => null)));
  for (const e of entries) {
    if (!e?.email) continue;
    const prev = byEmail.get(e.email);
    if (!prev || String(e.updatedAt ?? '') >= String(prev.updatedAt ?? '')) byEmail.set(e.email, e);
  }
  return [...byEmail.values()].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

export async function saveEntry(input) {
  const now = new Date().toISOString();
  const s = store();
  const existing = await s.get(entryKey(input.email), { type: 'json' }).catch(() => null);
  const leaveToken = newToken();
  const entry = {
    ...(existing ?? {}),
    ...input,
    consentAt: existing?.consentAt ?? now,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    leaveTokenHash: sha256(leaveToken),
    confirmationEmailStatus: 'pending',
    confirmationEmailSentAt: existing?.confirmationEmailSentAt ?? null,
  };
  await s.setJSON(entryKey(input.email), entry);
  return { entry, leaveToken };
}

export async function markConfirmation(email, sent) {
  const s = store();
  const entry = await s.get(entryKey(email), { type: 'json' }).catch(() => null);
  if (!entry) return;
  entry.confirmationEmailStatus = sent ? 'sent' : 'not_sent';
  if (sent) entry.confirmationEmailSentAt = new Date().toISOString();
  await s.setJSON(entryKey(email), entry);
}

export async function deleteByLeaveToken(token) {
  if (!token || String(token).length < 20) return false;
  const hash = sha256(token);
  const s = store();
  const { blobs } = await s.list({ prefix: 'entry/' });
  for (const b of blobs) {
    const e = await s.get(b.key, { type: 'json' }).catch(() => null);
    if (e?.leaveTokenHash === hash) {
      await s.delete(b.key);
      return true;
    }
  }
  // Legacy entries have no leave token; nothing else to delete.
  return false;
}

export const json = (b, s = 200, headers = {}) =>
  new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json', ...headers } });

export function admin(req) {
  if (!process.env.WAITLIST_ADMIN_TOKEN)
    return json({ error: 'admin_setup_needed', message: 'Set WAITLIST_ADMIN_TOKEN in Netlify to view/export demand.' }, 503);
  if (req.headers.get('x-admin-token') !== process.env.WAITLIST_ADMIN_TOKEN)
    return json({ error: 'forbidden', message: 'Admin token required.' }, 403);
  return null;
}

const count = (es, k, vals) => Object.fromEntries(vals.map((v) => [v, es.filter((e) => e[k] === v).length]));
export function demandOf(es) {
  const cities = new Map(), areas = new Map(), locales = {}, weeks = new Map();
  for (const e of es) {
    if (e.city) cities.set(e.city, (cities.get(e.city) ?? 0) + 1);
    if (e.postcode) areas.set(e.postcode.slice(0, 3), (areas.get(e.postcode.slice(0, 3)) ?? 0) + 1);
    locales[e.locale] = (locales[e.locale] ?? 0) + 1;
    const w = String(e.createdAt ?? '').slice(0, 10);
    weeks.set(w, (weeks.get(w) ?? 0) + 1);
  }
  const top = (m) => [...m].map(([city, count]) => ({ city, count })).sort((a, b) => b.count - a.count).slice(0, 20);
  return {
    total: es.length,
    surveyed: es.filter((e) => e.interest || e.frequency || e.fulfilment || e.city).length,
    interest: count(es, 'interest', ['documents', 'photos', 'both']),
    frequency: count(es, 'frequency', ['weekly', 'monthly', 'occasionally']),
    fulfilment: count(es, 'fulfilment', ['locker', 'delivery', 'either']),
    cities: top(cities),
    postcodeAreas: top(areas).map((x) => ({ area: x.city, count: x.count })),
    locales,
    byWeek: [...weeks].map(([week, count]) => ({ week, count })),
  };
}
const esc = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
export function entriesCsv(es) {
  const h = ['email', 'locale', 'postcode', 'city', 'interest', 'frequency', 'fulfilment', 'consentAt', 'createdAt', 'updatedAt', 'confirmationEmailStatus', 'confirmationEmailSentAt'];
  return '\uFEFF' + [h.join(','), ...es.map((e) => h.map((k) => esc(e[k])).join(','))].join('\n');
}
export function demandCsv(d) {
  const rows = [['total', '', d.total], ['surveyed', '', d.surveyed],
    ...Object.entries(d.interest).map(([k, v]) => ['interest', k, v]),
    ...Object.entries(d.frequency).map(([k, v]) => ['frequency', k, v]),
    ...Object.entries(d.fulfilment).map(([k, v]) => ['fulfilment', k, v]),
    ...d.cities.map((c) => ['city', c.city, c.count]),
    ...d.postcodeAreas.map((c) => ['postcodeArea', c.area, c.count])];
  return '\uFEFFsection,key,count\n' + rows.map((r) => r.map(esc).join(',')).join('\n');
}

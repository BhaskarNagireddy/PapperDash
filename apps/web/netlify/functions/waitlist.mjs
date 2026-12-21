import { emailConfigured, sendEmail, waitlistConfirmation } from './_email.mjs';
import { json, markConfirmation, saveEntry } from './_waitlist.mjs';

export const config = { path: '/v1/waitlist' };
export default async (req) => {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const b = await req.json().catch(() => null);
  const issues = [];
  const email = String(b?.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) issues.push({ path: 'email', message: 'invalid' });
  if (b?.consent !== true) issues.push({ path: 'consent', message: 'required' });
  const postcode = b?.postcode ? String(b.postcode).trim().replace(/\s/g, '') : undefined;
  if (postcode && !/^\d{5}$/.test(postcode)) issues.push({ path: 'postcode', message: 'invalid' });
  const pick = (k, vals) => (vals.includes(b?.[k]) ? b[k] : undefined);
  if (issues.length) return json({ error: 'validation_failed', message: 'Check the highlighted fields.', issues }, 422);
  const locale = b.locale === 'en' ? 'en' : 'sv';
  const { leaveToken } = await saveEntry({
    email, locale, postcode,
    interest: pick('interest', ['documents', 'photos', 'both']),
    frequency: pick('frequency', ['weekly', 'monthly', 'occasionally']),
    fulfilment: pick('fulfilment', ['locker', 'delivery', 'either']),
    city: b.city ? String(b.city).trim().slice(0, 80) : undefined,
  });
  // Confirmation email is sent only when a provider is configured; the
  // response tells the UI the truth so it never claims an unsent email.
  const result = await sendEmail({ to: email, ...waitlistConfirmation(locale, leaveToken) });
  await markConfirmation(email, result.sent);
  return json({ message: 'ok', emailSent: result.sent, emailConfigured: emailConfigured() }, 202);
};

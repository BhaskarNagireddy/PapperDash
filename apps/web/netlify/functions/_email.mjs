// Transactional email via Resend (free tier). No key configured = no email is
// sent and callers must say so honestly; never claim a confirmation was sent.
// Required Netlify env: RESEND_API_KEY, EMAIL_FROM (e.g. "PapperDash <no-reply@papperdash.se>",
// domain verified in Resend with DKIM/SPF records in Netlify DNS).
export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
export const publicWebUrl = () => (process.env.PUBLIC_WEB_URL ?? 'https://papperdash.se').replace(/\/$/, '');

export async function sendEmail({ to, subject, text }) {
  if (!emailConfigured()) return { sent: false, reason: 'not_configured' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { sent: false, reason: `provider_${res.status}` };
    const body = await res.json().catch(() => ({}));
    return { sent: true, id: body.id ?? null };
  } catch {
    return { sent: false, reason: 'provider_unreachable' };
  }
}

const copy = {
  sv: {
    waitlistSubject: 'Du står på PapperDash väntelista',
    waitlistBody: (leaveUrl) =>
      `Tack! Du står på väntelistan för PapperDash.\n\nVi lanserar först i Lund och Malmö och mejlar dig en gång när vi öppnar.\n\nVill du ta bort dig? Öppna länken:\n${leaveUrl}\n\n— PapperDash`,
    verifySubject: 'Bekräfta din e-postadress hos PapperDash',
    verifyBody: (url) =>
      `Välkommen till PapperDash!\n\nBekräfta din e-postadress genom att öppna länken (gäller i 24 timmar):\n${url}\n\nBeställningar öppnar med våra första stationer i Lund och Malmö.\n\n— PapperDash`,
    resetSubject: 'Återställ ditt PapperDash-lösenord',
    resetBody: (url) =>
      `Öppna länken för att välja ett nytt lösenord (gäller i 1 timme):\n${url}\n\nOm du inte bad om detta kan du ignorera mejlet.\n\n— PapperDash`,
  },
  en: {
    waitlistSubject: 'You are on the PapperDash waitlist',
    waitlistBody: (leaveUrl) =>
      `Thank you! You are on the PapperDash waitlist.\n\nWe are launching first in Lund and Malmö and will email you once when we open.\n\nWant to remove yourself? Open this link:\n${leaveUrl}\n\n— PapperDash`,
    verifySubject: 'Confirm your PapperDash email address',
    verifyBody: (url) =>
      `Welcome to PapperDash!\n\nConfirm your email address by opening this link (valid for 24 hours):\n${url}\n\nOrdering opens with our first stations in Lund and Malmö.\n\n— PapperDash`,
    resetSubject: 'Reset your PapperDash password',
    resetBody: (url) =>
      `Open this link to choose a new password (valid for 1 hour):\n${url}\n\nIf you did not ask for this, you can ignore this email.\n\n— PapperDash`,
  },
};

export const waitlistConfirmation = (locale, leaveToken) => {
  const t = copy[locale === 'en' ? 'en' : 'sv'];
  return { subject: t.waitlistSubject, text: t.waitlistBody(`${publicWebUrl()}/${locale}/waitlist/leave?token=${leaveToken}`) };
};
export const verifyEmailMessage = (locale, token) => {
  const t = copy[locale === 'en' ? 'en' : 'sv'];
  return { subject: t.verifySubject, text: t.verifyBody(`${publicWebUrl()}/${locale}/verify-email?token=${token}`) };
};
export const resetPasswordMessage = (locale, token) => {
  const t = copy[locale === 'en' ? 'en' : 'sv'];
  return { subject: t.resetSubject, text: t.resetBody(`${publicWebUrl()}/${locale}/reset-password?token=${token}`) };
};

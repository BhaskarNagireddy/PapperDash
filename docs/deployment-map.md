# PapperDash deployment map (pre-launch, ordering closed)

Last verified: 21 Dec 2026 (PR #23).

## Where things run

| Piece | Where | Notes |
| --- | --- | --- |
| Website (Next.js, sv/en) | Netlify project `papperdash`, domain `papperdash.se` (+ `www` redirect, HTTPS) | Auto-deploys from GitHub `main`. Public, ordering closed. |
| Waitlist + accounts API | Netlify Functions in `apps/web/netlify/functions/` (`/v1/waitlist`, `/v1/auth/*`, `/v1/status`, `/v1/admin/waitlist/*`) | Same domain, so the session cookie is first-party. |
| Waitlist data | Netlify Blobs store `papperdash-waitlist`, one blob per entry `entry/<sha256(email)>.json` (legacy `entries.json` still read/merged) | Email, locale, postcode, city, survey answers, consent/created/updated timestamps, confirmation-email status, leave-token hash. |
| Account data | Netlify Blobs store `papperdash-accounts`, one blob per user/session/token | Email, locale, scrypt password hash (never plain text), email-verified flag; session and one-time tokens stored only as SHA-256 hashes. |
| DNS | Netlify DNS zone for `papperdash.se` (nameservers at Loopia point to Netlify) | Apex/www records + Google verification TXT. Email DKIM/SPF records are added here when the email provider is set up. |
| Core backend (orders, payments, stations) | **Not deployed yet** — NestJS + Postgres in `services/core`, planned for a lean EU VPS at `api.papperdash.se` | Ordering, uploads and payments stay closed until company/VAT, Stripe live and fulfilment are ready. Accounts/waitlist migrate to Postgres then. |

## How the admin (Bhaskar) accesses demand data

1. Open <https://papperdash.se/sv/admin> and enter the admin token.
   The token lives in Netlify: project `papperdash` → Project configuration →
   Environment variables → `WAITLIST_ADMIN_TOKEN` (copy it to a password
   manager; consider rotating it to a Netlify "secret" afterwards).
2. The admin page shows total signups, survey answers, interest/frequency/
   fulfilment counts, top cities and postcode areas.
3. **Export waitlist CSV/Excel** and **Export demand CSV/Excel** download the
   entries and the aggregate demand summary for investor pitches. CSV opens
   directly in Excel.

## Confirmation emails (required before social promotion)

Waitlist confirmation, account email verification and password-reset emails are
sent through Resend (free tier) **only when these Netlify environment variables
are set**; until then no email is sent and the website says so honestly instead
of claiming a confirmation was sent:

- `RESEND_API_KEY` — API key from the Resend account (mark as secret).
- `EMAIL_FROM` — e.g. `PapperDash <no-reply@papperdash.se>`.
- `PUBLIC_WEB_URL=https://papperdash.se` — already set in `netlify.toml`.

Setup: create the free Resend account, add domain `papperdash.se`, add the
DKIM/SPF DNS records Resend shows into the Netlify DNS zone, wait for domain
verification, set the two env vars in Netlify, redeploy, then submit one
labelled test waitlist entry and confirm the email arrives and the entry shows
in the admin export (delete the test entry via its leave link afterwards).

## Environment variables (Netlify)

| Variable | Purpose | Secret |
| --- | --- | --- |
| `WAITLIST_ADMIN_TOKEN` | Admin demand view + CSV export | yes |
| `RESEND_API_KEY` | Transactional email | yes |
| `EMAIL_FROM` | Sender identity | no |
| `PUBLIC_WEB_URL` | Canonical site URL (in `netlify.toml`) | no |
| `CORE_URL` | Future core API origin; unset while ordering is closed | no |

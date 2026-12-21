# PapperDash hosting evaluation, SEO keywords and analytics plan

21 Dec 2026. Ordering closed; goal is social promotion + waitlist demand.

## Hosting evaluation

| Option | Cost | Fits now? | Verdict |
| --- | --- | --- | --- |
| **Netlify Free (current)** | 0 SEK; 300 credits/month hard limit (production deploy 15 credits, bandwidth 20 credits/GB, functions compute 10 credits/GB-hour). Site pauses if credits run out. | Yes: website + Functions + Blobs + DNS + HTTPS in one place, already live. | **Keep for promotion phase.** Watch credits weekly in Netlify; batch production deploys (each merge = 15 credits, so ~10 merges = half the month). |
| Netlify Personal / Pro | ~USD 9 / 20 per month, 1,000 / 3,000 credits | Only if promotion traffic or deploy frequency exhausts Free credits. | Upgrade trigger: credits >70% used mid-month, or site paused once. |
| Hetzner Cloud VPS (EU, e.g. CX22-class 2 vCPU/4 GB) | ~EUR 4–6/month ex VAT (prices changed in 2026; verify before buying) | Not needed yet; required later for core backend (NestJS + Postgres + file processing) at `api.papperdash.se`. | **Buy when ordering opens**, not before. Then website stays on Netlify, core + Postgres + backups on the VPS, uploads to EU object storage. |
| AWS minimal | ~USD 73/month even idle (earlier estimate) | Overkill and costly pre-revenue. | Revisit at scale / investor requirement. |
| Vercel / Render / Railway | Free tiers exist, paid from ~USD 7–20/month | Would mean migrating Functions/Blobs/DNS for no gain. | No. |

Recommendation: **stay on Netlify Free now (0 SEK), add Resend free tier for
email, buy one Hetzner EU VPS (~EUR 4–6/month) only when the core backend is
deployed for ordering.** Total pre-launch run cost: domain only.

Data locations and admin access: see `docs/deployment-map.md`.

## Keyword research (sv/en, Lund/Malmö)

Competitor language observed in Swedish search results (Speed Photo, CEWE,
Skriv Ut Online, BA Foto Lund, Express Photo Malmö): people search
"framkalla bilder", "skriva ut bilder från mobilen", "fotoutskrift",
"skriva ut dokument/PDF", plus city names. Document printing is dominated by
online-by-post services; photo printing by kiosks/labs. PapperDash's wedge:
both in one order, no student card, secure locker pickup or home delivery by a delivery rider, Lund/Malmö local.

Primary keywords now in titles/descriptions/keywords metadata (sv + en):

- SV: skriva ut dokument Lund, utskrift Malmö, framkalla bilder Lund,
  fotoutskrift Malmö, skriva ut PDF, printa bilder från mobilen,
  upphämtning i skåp, hemleverans utskrift, leverans med bud.
- EN: print documents Lund, printing Malmö, photo printing Lund,
  print photos Malmö, document printing Sweden, print PDF,
  secure locker pickup, home delivery printing, delivery rider.

Implemented: keyword-rich `<title>`/description sv/en, keywords meta,
Open Graph + Twitter cards with locale, canonical + hreflang alternates,
Organization JSON-LD with areaServed Lund/Malmö and document/photo services,
robots.txt + sitemap.xml (14 URLs) already live.

Content next steps (after promotion starts, driven by Search Console queries):
1. Landing sections/pages for "skriva ut dokument i Lund" and
   "framkalla bilder i Malmö" once station areas are known — do not publish
   fake addresses or opening hours.
2. FAQ content answering price, pickup, privacy/deletion, file types.
3. Google Business Profile only when a real station/host location exists.

## Search Console + Analytics setup plan

Already done (20 Dec 2026): Search Console domain property `papperdash.se`
verified via Netlify DNS TXT (keep that record), sitemap submitted
(14 pages discovered).

Remaining, in order:
1. Search Console → request indexing for `https://papperdash.se/sv`,
   `/en`, `/sv/waitlist`, `/en/waitlist` (URL Inspection → Request indexing).
2. Weekly: check Performance report (queries, impressions, CTR, position)
   and Pages index coverage; add keywords people actually used to page copy.
3. Google Analytics 4: create property + web stream for papperdash.se, copy
   the Measurement ID (`G-…`), set `NEXT_PUBLIC_GA_MEASUREMENT_ID` in Netlify
   env and redeploy. The site already ships consent-gated GA4 code: no ID or
   no visitor consent = no tracking. Link GA4 ↔ Search Console in GA4 admin.
4. Campaign tracking: use UTM links in every social post, e.g.
   `https://papperdash.se/sv/waitlist?utm_source=instagram&utm_medium=social&utm_campaign=waitlist-lund-malmo`
   so demand can be attributed per channel alongside the waitlist survey.
5. Investor snapshot: combine admin demand export (signups, city, interest)
   with GA4 sessions/conversion rate and Search Console impressions.

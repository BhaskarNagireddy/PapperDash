import { GoneException, Inject, Injectable } from '@nestjs/common';
import { WAITLIST_FREQUENCIES, WAITLIST_FULFILMENTS, WAITLIST_INTERESTS, type EmailProvider, type JoinWaitlistInput, type WaitlistDemand } from '@papperdash/contracts';
import { eq } from 'drizzle-orm';
import { Clock } from '../../platform/clock.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { DB, type Db } from '../../platform/database.js';
import { EMAIL_PROVIDER } from '../../platform/email.js';
import { newId, newSecret, sha256 } from '../../platform/ids.js';
import { RateLimiter } from '../../platform/rate-limit.js';
import { waitlistEmails } from './messages.js';
import { waitlistEntries } from './waitlist.schema.js';

@Injectable()
export class WaitlistService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
    private readonly clock: Clock,
    private readonly limits: RateLimiter,
  ) {}

  /**
   * Adds the address and sends one confirmation email with a removal link. Joining again only updates the
   * language and postcode and sends nothing, so the form cannot be used to flood someone's inbox, and the
   * answer is the same either way, so it does not reveal who is on the list.
   */
  async join(input: JoinWaitlistInput, clientIp: string): Promise<void> {
    await this.limits.enforce(`waitlist:${clientIp}`, this.config.rateLimits.waitlistPerIp, 'Too many sign-ups from this network. Try again later.');
    const now = this.clock.now();
    const token = newSecret();
    const inserted = await this.db
      .insert(waitlistEntries)
      .values({ id: newId('wl'), email: input.email, locale: input.locale, postcode: input.postcode ?? null, interest: input.interest ?? null, frequency: input.frequency ?? null, fulfilment: input.fulfilment ?? null, city: input.city ?? null, consentAt: now, leaveTokenHash: sha256(token), createdAt: now })
      .onConflictDoUpdate({ target: waitlistEntries.email, set: { locale: input.locale, postcode: input.postcode ?? null, interest: input.interest ?? null, frequency: input.frequency ?? null, fulfilment: input.fulfilment ?? null, city: input.city ?? null, consentAt: now } })
      .returning({ leaveTokenHash: waitlistEntries.leaveTokenHash });
    // On conflict the stored hash is kept, so a new token means this was a new entry.
    if (inserted[0]?.leaveTokenHash !== sha256(token)) return;
    const msg = waitlistEmails.joined(input.locale, `${this.config.publicWebUrl}/${input.locale}/waitlist/leave?token=${token}`);
    await this.email.send({ to: input.email, ...msg });
  }

  /** Aggregate demand for staff: counts only, no addresses or tokens ever leave this method. */
  async demand(): Promise<WaitlistDemand> {
    const rows = await this.db.select({ locale: waitlistEntries.locale, postcode: waitlistEntries.postcode, interest: waitlistEntries.interest, frequency: waitlistEntries.frequency, fulfilment: waitlistEntries.fulfilment, city: waitlistEntries.city, createdAt: waitlistEntries.createdAt }).from(waitlistEntries);
    const count = <T extends string>(keys: readonly T[], pick: (r: (typeof rows)[number]) => string | null) =>
      Object.fromEntries(keys.map((k) => [k, rows.filter((r) => pick(r) === k).length])) as Record<T, number>;
    const grouped = (pick: (r: (typeof rows)[number]) => string | null) => {
      const map = new Map<string, number>();
      for (const r of rows) { const k = pick(r); if (k) map.set(k, (map.get(k) ?? 0) + 1); }
      return [...map.entries()].map(([k, n]) => ({ k, count: n })).sort((a, b) => b.count - a.count || a.k.localeCompare(b.k));
    };
    const weekOf = (d: Date) => { const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); };
    return {
      total: rows.length,
      surveyed: rows.filter((r) => r.interest || r.frequency || r.fulfilment || r.city).length,
      interest: count(WAITLIST_INTERESTS, (r) => r.interest),
      frequency: count(WAITLIST_FREQUENCIES, (r) => r.frequency),
      fulfilment: count(WAITLIST_FULFILMENTS, (r) => r.fulfilment),
      cities: grouped((r) => r.city).slice(0, 20).map(({ k, count: n }) => ({ city: k, count: n })),
      postcodeAreas: grouped((r) => (r.postcode ? r.postcode.slice(0, 3) : null)).slice(0, 20).map(({ k, count: n }) => ({ area: k, count: n })),
      locales: Object.fromEntries(grouped((r) => r.locale).map(({ k, count: n }) => [k, n])),
      byWeek: grouped((r) => weekOf(r.createdAt)).sort((a, b) => a.k.localeCompare(b.k)).map(({ k, count: n }) => ({ week: k, count: n })),
    };
  }

  /** Deletes the entry for a removal link. */
  async leave(token: string): Promise<void> {
    const deleted = await this.db.delete(waitlistEntries).where(eq(waitlistEntries.leaveTokenHash, sha256(token))).returning({ id: waitlistEntries.id });
    if (!deleted.length) throw new GoneException({ error: 'link_expired', message: 'This link was already used, so you are not on the waitlist.' });
  }
}

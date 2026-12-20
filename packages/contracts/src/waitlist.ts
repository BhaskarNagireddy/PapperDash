import { z } from 'zod';
import { Email, LOCALES } from './identity.js';

/**
 * The waitlist, shown until the pilot station opens (ADR 0010). Stores only what is needed to send one email
 * when ordering opens: the address, the language, an optional postcode (to choose where stations go) and when
 * consent was given. Every confirmation email carries a link that removes the entry.
 */
export const WAITLIST_INTERESTS = ['documents', 'photos', 'both'] as const;
export const WAITLIST_FREQUENCIES = ['weekly', 'monthly', 'occasionally'] as const;
export const WAITLIST_FULFILMENTS = ['locker', 'delivery', 'either'] as const;

export const JoinWaitlistInput = z.object({
  email: Email,
  locale: z.enum(LOCALES).default('sv'),
  /** Swedish postcode, "223 50" or "22350". Optional. */
  postcode: z
    .string()
    .trim()
    .regex(/^\d{3} ?\d{2}$/)
    .transform((s) => s.replace(' ', ''))
    .optional(),
  /** Optional demand-survey answers, used only as anonymised aggregates to evaluate demand and place stations. */
  interest: z.enum(WAITLIST_INTERESTS).optional(),
  frequency: z.enum(WAITLIST_FREQUENCIES).optional(),
  fulfilment: z.enum(WAITLIST_FULFILMENTS).optional(),
  city: z.string().trim().min(1).max(80).optional(),
  /** The visitor ticked "Email me when PapperDash opens". Required: no consent, no entry. */
  consent: z.literal(true),
});
export type JoinWaitlistInput = z.infer<typeof JoinWaitlistInput>;

export const LeaveWaitlistInput = z.object({ token: z.string().min(20).max(200) });

/** Aggregate demand only — never individual addresses. Staff/admin surface. */
export interface WaitlistDemand {
  total: number;
  surveyed: number;
  interest: Record<(typeof WAITLIST_INTERESTS)[number], number>;
  frequency: Record<(typeof WAITLIST_FREQUENCIES)[number], number>;
  fulfilment: Record<(typeof WAITLIST_FULFILMENTS)[number], number>;
  cities: { city: string; count: number }[];
  postcodeAreas: { area: string; count: number }[];
  locales: Record<string, number>;
  byWeek: { week: string; count: number }[];
}

/** What the website needs to know about the service right now. */
export interface ServiceStatus {
  /** False until the pilot station runs: accounts and uploads work, placing orders does not. */
  ordering: boolean;
}

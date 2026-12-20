import { z } from 'zod';
import { COLOUR_MODES, FULFILMENT_METHODS, type Money } from './orders.js';

export const MARKETS = ['SE'] as const;
export type Market = (typeof MARKETS)[number];

/**
 * A price for every order whose printed pages (pages x copies) fall in [fromPages, toPages].
 * Prices are in minor units (öre) and include VAT.
 */
export const PriceTier = z.object({
  fromPages: z.int().min(1),
  toPages: z.int().min(1),
  priceMinor: z.int().min(0).max(10_000_00),
});
export type PriceTier = z.infer<typeof PriceTier>;

/** Tiers must start at page 1 and cover every page up to maxPages with no gaps or overlaps. */
function tiersCover(tiers: PriceTier[], maxPages: number): string | null {
  let next = 1;
  for (const t of tiers) {
    if (t.fromPages !== next) return `Tier starting at ${t.fromPages} should start at ${next}`;
    if (t.toPages < t.fromPages) return `Tier ${t.fromPages}-${t.toPages} ends before it starts`;
    next = t.toPages + 1;
  }
  return next - 1 === maxPages ? null : `Tiers end at ${next - 1} pages but the order limit is ${maxPages}`;
}

/** Photo print pricing, admin-editable with the rest of the price list. Prices include VAT. */
export const PhotoPricing = z.object({
  /** Single printed copy by size, minor units. */
  singleMinor: z.object({
    '10x15': z.int().min(0).max(100_000),
    '13x18': z.int().min(0).max(100_000),
    '15x15': z.int().min(0).max(100_000),
  }),
  /** Pack prices by quantity (any size); the cheapest pack/single combination prices an order. */
  packs: z.array(z.object({ quantity: z.int().min(2).max(100), priceMinor: z.int().min(0).max(1_000_000) })).max(20),
  /** Home-delivery fee charged by PapperDash for photo orders, minor units. */
  deliveryMinor: z.int().min(0).max(100_000),
});
export type PhotoPricing = z.infer<typeof PhotoPricing>;

/** Earlier agreed pricing, used until Bhaskar changes it in admin: singles 19/29/29 kr, packs 5/49, 10/79, 20/129 kr, delivery 39 kr. */
export const DEFAULT_PHOTO_PRICING: PhotoPricing = {
  singleMinor: { '10x15': 1900, '13x18': 2900, '15x15': 2900 },
  packs: [
    { quantity: 5, priceMinor: 4900 },
    { quantity: 10, priceMinor: 7900 },
    { quantity: 20, priceMinor: 12900 },
  ],
  deliveryMinor: 3900,
};

export const PriceListInput = z
  .object({
    photo: PhotoPricing.default(DEFAULT_PHOTO_PRICING),
    currency: z.enum(['SEK', 'DKK', 'EUR']),
    /** VAT included in the prices, in basis points (2500 = 25 %). */
    vatRateBp: z.int().min(0).max(5000),
    /** Most printed pages (pages x copies) one order may have. */
    maxPages: z.int().min(1).max(1000),
    /** Largest upload accepted, in megabytes. */
    maxFileMb: z.int().min(1).max(200),
    bwTiers: z.array(PriceTier).min(1).max(50),
    /** Null = colour printing is not offered in this market (the prototype prints black and white only). */
    colourTiers: z.array(PriceTier).min(1).max(50).nullable(),
  })
  .superRefine((p, ctx) => {
    for (const key of ['bwTiers', 'colourTiers'] as const) {
      const tiers = p[key];
      if (!tiers) continue;
      const problem = tiersCover(tiers, p.maxPages);
      if (problem) ctx.addIssue({ code: 'custom', path: [key], message: problem });
    }
  });
export type PriceListInput = z.infer<typeof PriceListInput>;

export interface PriceListView extends PriceListInput {
  id: string;
  market: Market;
  activeFrom: string;
}

export const QuoteInput = z.object({
  market: z.enum(MARKETS).default('SE'),
  /** Pages selected for printing from the document (after the page range is applied). */
  pages: z.int().min(1).max(10_000),
  copies: z.int().min(1).max(100).default(1),
  colour: z.enum(COLOUR_MODES).default('bw'),
  fulfilment: z.enum(FULFILMENT_METHODS),
});
export type QuoteInput = z.infer<typeof QuoteInput>;

/**
 * PapperDash prices printing only. For delivery orders the delivery partner's own app quotes and
 * charges the delivery fee to the customer; it is never part of a PapperDash quote.
 */
export interface QuoteLine {
  kind: 'printing' | 'delivery';
  description: string;
  amount: Money;
}

export interface Quote {
  priceListId: string;
  printedPages: number;
  lines: QuoteLine[];
  total: Money;
  /** The VAT contained in the total. */
  vat: Money;
}

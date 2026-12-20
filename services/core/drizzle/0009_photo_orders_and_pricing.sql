ALTER TABLE "orders"."orders" ADD COLUMN "kind" text DEFAULT 'document' NOT NULL;--> statement-breakpoint
ALTER TABLE "orders"."orders" ADD COLUMN "item" jsonb;--> statement-breakpoint
ALTER TABLE "pricing"."price_lists" ADD COLUMN "photo" jsonb;--> statement-breakpoint
-- Photo pricing (Bhaskar, 20 Dec 2026: use earlier pricing for now, change later in admin).
-- Singles 10x15/13x18/15x15 = 19/29/29 kr, packs 5/49, 10/79, 20/129 kr, photo home delivery 39 kr.
-- Document tiers unchanged: 1-5/10, 6-15/16, 16-25/25, 26-50/50 kr.
INSERT INTO "pricing"."price_lists"
  ("id", "market", "currency", "vat_rate_bp", "max_pages", "max_file_mb", "bw_tiers", "colour_tiers", "photo", "active_from", "created_by", "created_at")
VALUES (
  'prl_seed_se_photo_pricing', 'SE', 'SEK', 2500, 50, 50,
  '[{"fromPages":1,"toPages":5,"priceMinor":1000},{"fromPages":6,"toPages":15,"priceMinor":1600},{"fromPages":16,"toPages":25,"priceMinor":2500},{"fromPages":26,"toPages":50,"priceMinor":5000}]',
  NULL,
  '{"singleMinor":{"10x15":1900,"13x18":2900,"15x15":2900},"packs":[{"quantity":5,"priceMinor":4900},{"quantity":10,"priceMinor":7900},{"quantity":20,"priceMinor":12900}],"deliveryMinor":3900}',
  '2026-12-20T00:00:00Z', 'seed', '2026-12-20T00:00:00Z'
);

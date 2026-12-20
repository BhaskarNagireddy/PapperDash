import { pgSchema, text, timestamp } from 'drizzle-orm/pg-core';

export const notifications = pgSchema('notifications');

/**
 * One row per order email actually handed to the email provider, keyed by the event/refund that caused it.
 * The row is written before sending, so a crash or a redelivered event can never send the same email twice;
 * it is removed again if the provider refuses, so the outbox retry can try once more.
 */
export const sentNotifications = notifications.table('sent_notifications', {
  dedupeKey: text('dedupe_key').primaryKey(),
  orderId: text('order_id').notNull(),
  kind: text('kind').notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }).notNull(),
});

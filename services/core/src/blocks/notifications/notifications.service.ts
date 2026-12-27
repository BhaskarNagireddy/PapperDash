import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { EmailProvider, Money, OrderStateChanged, RefundIssued } from '@papperdash/contracts';
import { eq } from 'drizzle-orm';
import { Clock } from '../../platform/clock.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { DB, type Db } from '../../platform/database.js';
import { EMAIL_PROVIDER } from '../../platform/email.js';
import { PeriodicJob } from '../../platform/periodic.js';
import { Leases } from '../../platform/leases.js';
import { EventBus } from '../../platform/events.js';
import { IdentityService } from '../identity/index.js';
import { OrdersService } from '../orders/index.js';
import { orderEmail, type OrderEmailKind } from './messages.js';
import { sentNotifications } from './notifications.schema.js';

/** Events older than this are not emailed: a first deploy (or a long outage) must not mail customers about old orders. */
export const MAX_NOTIFICATION_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const STATE_EMAILS: Partial<Record<OrderStateChanged['payload']['to'], OrderEmailKind>> = {
  Paid: 'paid',
  Ready: 'ready',
  OutForDelivery: 'out-for-delivery',
  // Refunded is emailed from payments.RefundIssued instead, so partial refunds are covered and a full
  // refund (which also moves the order to Refunded) never sends two emails.
};

/**
 * Customer order emails, driven by outbox events. Handlers run outside the relay transaction (they call the
 * email provider) and are idempotent: the processed-event marker plus a sent_notifications row per event/refund
 * mean redelivery, retries and restarts never send the same email twice. Logs carry IDs and kinds only —
 * never addresses, file names or file contents.
 */
@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(NotificationsService.name);

  private readonly reminders = new PeriodicJob('Pickup reminders', this.log);

  constructor(
    private readonly leases: Leases,
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
    private readonly clock: Clock,
    private readonly bus: EventBus,
    private readonly identity: IdentityService,
    private readonly orders: OrdersService,
  ) {}

  onModuleInit() {
    if (this.config.simulatedQueue && this.config.devPayments && !this.config.email && this.config.outboxPollMs > 0) {
      this.reminders.start(60000, () => this.leases.runExclusive('pickup-reminders', 60000, () => this.remindPickups()));
    }
    const own = { transactional: false };
    this.bus.subscribe<OrderStateChanged>('orders.OrderStateChanged', 'notifications.order-email', (e) => this.onOrderState(e), own);
    this.bus.subscribe<RefundIssued>('payments.RefundIssued', 'notifications.refund-email', (e) => this.onRefund(e), own);
  }

  onModuleDestroy() {
    return this.reminders.stop();
  }

  async remindPickups(): Promise<void> {
    if (!this.config.simulatedQueue || !this.config.devPayments || this.config.email) return;
    let cursor = '';
    const now = this.clock.now();
    for (;;) {
      const ids = await this.orders.pendingPickupIds(cursor, now);
      for (const id of ids) {
        cursor = id;
        const order = await this.orders.getById(id);
        if (!order || order.state !== 'Ready') continue;
        const ready = Date.parse(order.updatedAt);
        const hours = (this.clock.now().getTime() - ready) / 3600000;
        if (hours < 24 || hours >= 48) continue;
        const kind = hours >= 44 ? 'pickup-44' : 'pickup-24';
        try {
          await this.sendOnce(`${kind}:${id}:${ready}`, kind, id, { pickupDeadline: new Date(ready + 48 * 3600000) });
        } catch {
          this.log.warn(`Pickup reminder failed for order ${id}. Will retry while eligible.`);
        }
      }
      if (ids.length < 100) return;
    }
  }

  private async onOrderState(event: OrderStateChanged): Promise<void> {
    const kind = STATE_EMAILS[event.payload.to];
    if (!kind || this.stale(event.occurredAt)) return;
    await this.sendOnce(`event:${event.id}`, kind, event.payload.orderId, {});
  }

  private async onRefund(event: RefundIssued): Promise<void> {
    if (this.stale(event.occurredAt)) return;
    await this.sendOnce(`refund:${event.payload.refundId}`, 'refunded', event.payload.orderId, {
      amount: event.payload.amount,
      fullRefund: event.payload.full,
    });
  }

  private stale(occurredAt: string): boolean {
    return this.clock.now().getTime() - new Date(occurredAt).getTime() > MAX_NOTIFICATION_AGE_MS;
  }

  private async sendOnce(
    dedupeKey: string,
    kind: OrderEmailKind,
    orderId: string,
    extra: { pickupDeadline?: Date; amount?: Money; fullRefund?: boolean },
  ): Promise<void> {
    const order = await this.orders.getById(orderId);
    const contact = order ? await this.identity.contactFor(order.customerId) : null;
    if (!order || !contact) {
      this.log.warn(`No recipient for ${kind} email for order ${orderId}; skipping`);
      return;
    }
    if (extra.pickupDeadline && (order.state !== 'Ready' || order.fulfilment !== 'locker' ||
      Date.parse(order.updatedAt) + 48 * 3600000 !== extra.pickupDeadline.getTime() || this.clock.now() >= extra.pickupDeadline)) return;
    const inserted = await this.db
      .insert(sentNotifications)
      .values({ dedupeKey, orderId, kind, sentAt: this.clock.now() })
      .onConflictDoNothing()
      .returning();
    if (!inserted.length) return; // already sent (redelivery or retry after a crash)
    const message = orderEmail(kind, contact.locale, {
      pickupDeadline: extra.pickupDeadline,
      reference: order.reference,
      orderUrl: `${this.config.publicWebUrl}/${contact.locale}/orders/${order.id}`,
      amount: extra.amount ?? order.total,
      fullRefund: extra.fullRefund,
    });
    try {
      await this.email.send({ to: contact.email, ...message });
    } catch (err) {
      // The provider refused: forget the marker so the outbox retry sends it then, and let the relay retry.
      await this.db.delete(sentNotifications).where(eq(sentNotifications.dedupeKey, dedupeKey));
      throw err;
    }
    this.log.log(`Sent ${kind} email for order ${orderId}`);
  }
}

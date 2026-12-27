import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import {
  canTransition,
  selectedPages,
  type AdminOrderDetailView,
  type AdminOrderTransitionInput,
  type CreateOrderInput,
  type CreatePhotoOrderInput,
  type PhotoOrderQuoteView,
  type CurrentUser,
  type FulfilmentMethod,
  type Money,
  type OrderActor,
  type OrderEvent,
  type OrderQuoteView,
  type OrderState,
  type OrderStateChanged,
  type OrderView,
  type PrintSettings,
  type Role,
} from '@papperdash/contracts';
import { and, asc, desc, eq, gt, inArray, lt, lte, or, sql } from 'drizzle-orm';
import { Clock } from '../../platform/clock.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { DB, type Db } from '../../platform/database.js';
import { EventBus, Outbox } from '../../platform/events.js';
import { humanCode, newId } from '../../platform/ids.js';
import { Leases } from '../../platform/leases.js';
import { PeriodicJob } from '../../platform/periodic.js';
import { DocumentsService } from '../documents/index.js';
import { PricingService } from '../pricing/index.js';
import { StationsService } from '../stations/index.js';
import { orderStateHistory, orders } from './orders.schema.js';
import { routePaidOrder } from './simulated-queue.js';
import { availableLocker, simulatedLocker, simulatedStationPlan } from './simulated-station.js';

type OrderRow = typeof orders.$inferSelect;

const STAFF_ROLES: Role[] = ['support', 'admin'];
/** A draft nobody has paid for in a day is abandoned. Cancelling it lets its file be deleted on schedule. */
export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

class NoSimulatedLocker extends Error {}

export class InvalidTransitionError extends ConflictException {
  constructor(from: OrderState, to: OrderState) {
    super({ error: 'invalid_transition', message: `An order cannot go from ${from} to ${to}.` });
  }
}

@Injectable()
export class OrdersService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(OrdersService.name);
  private readonly recovery = new PeriodicJob('Simulator recovery', this.log);
  private readonly expiryJob = new PeriodicJob('Draft expiry', this.log);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly leases: Leases,
    private readonly bus: EventBus,
    private readonly outbox: Outbox,
    private readonly documents: DocumentsService,
    private readonly pricing: PricingService,
    private readonly stations: StationsService,
  ) {}

  onModuleInit() {
    if (this.config.simulatedQueue && this.config.devPayments) {
      if (this.config.outboxPollMs > 0) {
        this.recovery.start(15000, () => this.leases.runExclusive('simulator-recovery', 15000, () => this.recoverSimulations()));
      }
      this.bus.subscribe<OrderStateChanged>(
        'orders.OrderStateChanged',
        'orders.simulated-queue',
        async ({ payload }) => {
          if (payload.to !== 'Paid') return;
          await this.resumeSimulation(payload.orderId);
        },
        { transactional: false },
      );
    }
    // One instance runs it per interval; the lease outlives the interval so others skip rather than repeat it.
    this.expiryJob.start(this.config.expirySweepMs, () => this.leases.runExclusive('draft-expiry', this.config.expirySweepMs, () => this.expireDrafts()));
  }

  async onModuleDestroy() {
    await Promise.all([this.recovery.stop(), this.expiryJob.stop()]);
  }

  // A payment event can already be acknowledged when an offline station reopens.
  // ADR 0010 starts the pickup window at Ready, even if the station later goes offline.
  private lockerCutoff(): Date {
    return new Date(this.clock.now().getTime() - 48 * 60 * 60 * 1000);
  }

  async recoverSimulations(): Promise<void> {
    if (!this.config.simulatedQueue || !this.config.devPayments) return;
    await this.leases.pruneExpiredDoorCycles();
    const cutoff = this.lockerCutoff();
    let cursor = '';
    for (;;) {
      const rows = await this.db.select({ id: orders.id }).from(orders)
        .where(and(gt(orders.id, cursor), or(
          inArray(orders.state, ['Paid', 'Queued', 'Printing', 'Printed', 'Collected', 'ReadyForCourier', 'OutForDelivery', 'Delivered']),
          and(eq(orders.state, 'Ready'), eq(orders.fulfilment, 'locker'), lte(orders.updatedAt, cutoff)),
        )))
        .orderBy(asc(orders.id)).limit(100);
      for (const row of rows) {
        cursor = row.id;
        await this.resumeSimulation(row.id);
      }
      if (rows.length < 100) return;
    }
  }

  async simulateDoor(user: CurrentUser, station: string, id: string, close?: string) {
    if (!this.config.simulatedQueue || !this.config.devPayments) throw new NotFoundException();
    if (user.stationId !== station) throw new ForbiddenException();
    const row = await this.find(id);
    if (!row || row.customerId !== user.id || row.stationId !== station || row.fulfilment !== 'locker') throw new NotFoundException();
    if (row.state !== 'Ready' || row.updatedAt <= this.lockerCutoff()) throw new ConflictException();
    if (await this.stations.problemFor(station, 'locker')) throw new ConflictException();
    const ready = (await this.history(id)).filter((entry) => entry.toState === 'Ready');
    const lockerId = ready.length === 1 && /^Packed in locker (L-\d{2}); QR /.exec(ready[0]?.reason ?? '')?.[1];
    if (!lockerId || row.updatedAt <= this.lockerCutoff()) throw new ConflictException();
    const name = `sim-door:${id}:${row.version}`;
    const digest = (value: string) => createHash('sha256').update(value).digest('hex');
    if (close === undefined) {
      const nonce = randomUUID();
      await this.db.transaction(async (tx) => {
        const [locked] = await tx.select({ version: orders.version }).from(orders).where(eq(orders.id, id)).for('update');
        if (locked?.version !== row.version || row.updatedAt <= this.lockerCutoff()) throw new ConflictException();
        if (!(await this.leases.claimOnce(tx, name, digest(nonce), 60_000))) throw new ConflictException();
      });
      return { lockerId, nonce };
    }
    await this.apply(row, 'Collected', { kind: 'customer', userId: user.id }, 'Simulated locker door closed', {}, { name, holder: digest(close) });
    await this.resumeSimulation(id);
    return { lockerId };
  }

  private async resumeSimulation(id: string): Promise<void> {
    const row = await this.find(id);
    if (!row) return;
    if (row.state === 'Ready') {
      if (row.fulfilment !== 'locker' || row.updatedAt > this.lockerCutoff()) return;
      try {
        await this.apply(row, 'SupportRequired', { kind: 'system', block: 'orders' }, '48-hour pickup window ended. Staff must empty the locker.');
      } catch (error) {
        // Collection or another worker may have committed against the same version.
        if (!(error instanceof ConflictException) || (await this.find(id))?.version === row.version) throw error;
      }
      return;
    }
    if (row.state === 'Collected' && row.fulfilment === 'locker') {
      try {
        await this.apply(row, 'Completed', { kind: 'system', block: 'orders' }, 'Simulated locker collection complete');
      } catch (error) {
        if (!(error instanceof ConflictException) || (await this.find(id))?.state !== 'Completed') throw error;
      }
      return;
    }
    if (row.state === 'Paid') {
      return routePaidOrder(
        async () => row,
        (station, method) => this.stations.problemFor(station, method),
        (order) => this.runSimulation(order),
      );
    }
    await this.runSimulation(row);
  }

  private async runSimulation(initial: OrderRow): Promise<void> {
    const method = initial.fulfilment as FulfilmentMethod;
    const plan = simulatedStationPlan(method, simulatedLocker(initial.id));
    const index = initial.state === 'Paid' ? -1 : plan.findIndex((step) => step.to === initial.state);
    if (index < 0 && initial.state !== 'Paid') return;
    let current = initial;
    for (const step of plan.slice(index + 1)) {
      if (method !== 'delivery' && (!current.stationId || await this.stations.problemFor(current.stationId, method))) return;
      try {
        await this.apply(current, step.to, { kind: 'system', block: 'orders' }, step.reason);
      } catch (error) {
        if (error instanceof NoSimulatedLocker) return;
        if (error instanceof ConflictException && (await this.find(initial.id))?.version !== current.version) return;
        throw error;
      }
      const next = await this.find(initial.id);
      if (!next || next.state !== step.to || next.version !== current.version + 1) return;
      current = next;
    }
  }

  async create(user: CurrentUser, input: CreateOrderInput): Promise<OrderView> {
    if (!this.config.orderingEnabled) {
      throw new ServiceUnavailableException({ error: 'ordering_closed', message: 'Ordering opens with our first station. Join the waitlist and we will email you.' });
    }
    if (!user.emailVerified) {
      throw new ForbiddenException({ error: 'email_not_verified', message: 'Confirm your email address before placing an order. Check your inbox for the link.' });
    }
    const { stationId, pages, quote } = await this.prepare(user, input);
    const now = this.clock.now();
    const row: OrderRow = {
      id: newId('ord'),
      reference: `PD-${humanCode(6)}`,
      customerId: user.id,
      kind: 'document',
      documentId: input.documentId,
      item: null,
      settings: input.settings,
      pages,
      fulfilment: input.fulfilment,
      stationId,
      state: 'Draft',
      // The price is fixed when the order is created and shown before payment.
      totalMinor: quote.total.amountMinor,
      currency: quote.total.currency,
      version: 0,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.transaction(async (tx) => {
      await tx.insert(orders).values(row);
      await this.outbox.append<OrderEvent>(tx, {
        type: 'orders.OrderCreated',
        version: 1,
        aggregateId: row.id,
        payload: { orderId: row.id, customerId: user.id, fulfilment: input.fulfilment, stationId, documentId: input.documentId, kind: 'document' },
      });
    });
    return toView(row);
  }

  /** Creates a persisted photo-print order referencing the customer's uploaded image document. */
  async createPhoto(user: CurrentUser, input: CreatePhotoOrderInput): Promise<OrderView> {
    if (!this.config.orderingEnabled) {
      throw new ServiceUnavailableException({ error: 'ordering_closed', message: 'Ordering opens with our first station. Join the waitlist and we will email you.' });
    }
    if (!user.emailVerified) {
      throw new ForbiddenException({ error: 'email_not_verified', message: 'Confirm your email address before placing an order. Check your inbox for the link.' });
    }
    const { stationId, total } = await this.preparePhoto(user, input);
    const now = this.clock.now();
    const row: OrderRow = {
      id: newId('ord'),
      reference: `PD-${humanCode(6)}`,
      customerId: user.id,
      kind: 'photo',
      documentId: input.documentId,
      item: input.photo,
      settings: { colour: 'colour', duplex: false, copies: input.photo.quantity, paperSize: 'A4' },
      pages: 1,
      fulfilment: input.photo.fulfilment,
      stationId,
      state: 'Draft',
      totalMinor: total.amountMinor,
      currency: total.currency,
      version: 0,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.transaction(async (tx) => {
      await tx.insert(orders).values(row);
      await this.outbox.append<OrderEvent>(tx, {
        type: 'orders.OrderCreated',
        version: 1,
        aggregateId: row.id,
        payload: { orderId: row.id, customerId: user.id, fulfilment: input.photo.fulfilment, stationId, documentId: input.documentId, kind: 'photo' },
      });
    });
    return toView(row);
  }

  async quotePhoto(user: CurrentUser, input: CreatePhotoOrderInput): Promise<PhotoOrderQuoteView> {
    const { quote } = await this.preparePhoto(user, input);
    return { photo: input.photo, ...quote };
  }

  private async preparePhoto(user: CurrentUser, input: CreatePhotoOrderInput) {
    const stationId = await this.checkStation(user, input.photo.fulfilment, input.photo.stationId);
    const { contentType } = await this.documents.getPrintable(user.id, input.documentId);
    if (contentType !== 'image/jpeg' && contentType !== 'image/png') {
      throw new BadRequestException({ error: 'photo_image_required', message: 'Upload a JPG or PNG photo to print.' });
    }
    const quote = await this.pricing.quotePhoto({ market: 'SE', size: input.photo.size, quantity: input.photo.quantity, fulfilment: input.photo.fulfilment });
    return { stationId, quote, total: quote.total };
  }

  private async checkStation(user: CurrentUser, fulfilment: FulfilmentMethod, requested?: string): Promise<string | null> {
    let stationId = requested ?? null;
    if (user.stationId) {
      if (fulfilment !== 'walk-up' || (stationId && stationId !== user.stationId)) {
        throw new ForbiddenException({ error: 'station_session', message: 'At a station you can only print here. Use your phone for pickup or delivery orders.' });
      }
      stationId = user.stationId;
    } else if (stationId) {
      const problem = await this.stations.problemFor(stationId, fulfilment);
      if (problem) throw new UnprocessableEntityException(problem);
    }
    return stationId;
  }

  /** Staff/admin: recent orders across customers, optionally filtered by state. For the admin console. */
  async listForStaff(state?: OrderState, limit = 100): Promise<OrderView[]> {
    const rows = await this.db
      .select()
      .from(orders)
      .where(state ? eq(orders.state, state) : undefined)
      .orderBy(desc(orders.createdAt))
      .limit(Math.min(limit, 200));
    return rows.map(toView);
  }

  /** Staff/admin console detail: the order plus its audit history. Role-gated at the controller and here. */
  async detailForStaff(user: CurrentUser, orderId: string): Promise<AdminOrderDetailView> {
    this.requireStaff(user);
    const order = await this.getForUser(user, orderId);
    const rows = await this.history(orderId);
    return {
      order,
      history: rows.map((r) => ({
        id: r.id,
        orderId: r.orderId,
        from: r.fromState as OrderState,
        to: r.toState as OrderState,
        actor: r.actor as OrderActor,
        reason: r.reason,
        at: r.at.toISOString(),
      })),
    };
  }

  /**
   * Staff/admin console transition, through the same state machine as every other surface. The staff actor
   * and reason land in the state history and the OrderStateChanged event (the audit trail). Money states are
   * refused: Paid only comes from a confirmed payment and Refunded only from an issued refund
   * (POST /admin/orders/:id/refunds), so the console can never fake either.
   */
  async transitionByStaff(user: CurrentUser, orderId: string, input: AdminOrderTransitionInput): Promise<OrderView> {
    this.requireStaff(user);
    if (input.to === 'Paid' || input.to === 'AwaitingPayment' || input.to === 'Refunded' || input.to === 'Draft') {
      throw new UnprocessableEntityException({
        error: 'staff_transition_forbidden',
        message: `Staff cannot move an order to ${input.to}. Paid comes from a confirmed payment; use the refund endpoint for refunds.`,
      });
    }
    await this.getForUser(user, orderId); // 404 for unknown orders, same as the customer view
    return this.transition(orderId, input.to, { kind: 'staff', userId: user.id }, input.reason);
  }

  private requireStaff(user: CurrentUser): void {
    if (!user.roles.some((r) => STAFF_ROLES.includes(r))) throw new ForbiddenException({ error: 'forbidden', message: 'You do not have access to this.' });
  }

  /**
   * The price of this order if it were placed now, from exactly the checks `create` runs. Works while ordering
   * is closed and before the email is confirmed, so customers can see what their document will cost.
   */
  async quote(user: CurrentUser, input: CreateOrderInput): Promise<OrderQuoteView> {
    const { pages, documentPages, quote } = await this.prepare(user, input);
    return { pages, documentPages, quote };
  }

  /** Validates an order and prices it: the station, the customer's own processed file, its page range, the price list. */
  private async prepare(user: CurrentUser, input: CreateOrderInput) {
    const stationId = await this.checkStation(user, input.fulfilment, input.stationId);
    // The file must be the customer's own and ready; the page range must exist in it; the price list must accept it.
    const { pageCount } = await this.documents.getPrintable(user.id, input.documentId);
    const selection = selectedPages(input.settings.pageRange, pageCount);
    if ('error' in selection) throw new BadRequestException({ error: 'invalid_page_range', message: selection.error });
    const pages = selection.pages.length;
    const quote = await this.pricing.quote({ market: 'SE', pages, copies: input.settings.copies, colour: input.settings.colour, fulfilment: input.fulfilment });
    return { stationId, pages, documentPages: pageCount, quote };
  }

  async listForCustomer(customerId: string, limit = 50): Promise<OrderView[]> {
    const rows = await this.db.select().from(orders).where(eq(orders.customerId, customerId)).orderBy(desc(orders.createdAt)).limit(limit);
    return rows.map(toView);
  }

  /** Customers see only their own orders; support and admin see all. Others get 404, never 403, so IDs are not probeable. */
  async getForUser(user: CurrentUser, orderId: string): Promise<OrderView> {
    const row = await this.find(orderId);
    if (!row || (row.customerId !== user.id && !user.roles.some((r) => STAFF_ROLES.includes(r)))) throw new NotFoundException();
    return toView(row);
  }

  /** For other blocks acting on behalf of the system (payments, fulfilment). Not exposed over HTTP. */
  async pendingPickupIds(after: string, now: Date): Promise<string[]> {
    const hour = 3600000;
    const rows = await this.db.select({ id: orders.id }).from(orders)
      .where(and(gt(orders.id, after), eq(orders.state, 'Ready'), eq(orders.fulfilment, 'locker'),
        gt(orders.updatedAt, new Date(now.getTime() - 48 * hour)),
        lte(orders.updatedAt, new Date(now.getTime() - 24 * hour))))
      .orderBy(asc(orders.id)).limit(100);
    return rows.map((row) => row.id);
  }

  async getById(orderId: string): Promise<OrderView | null> {
    const row = await this.find(orderId);
    return row ? toView(row) : null;
  }

  async history(orderId: string) {
    return this.db.select().from(orderStateHistory).where(eq(orderStateHistory.orderId, orderId)).orderBy(orderStateHistory.at);
  }

  async cancelByCustomer(user: CurrentUser, orderId: string): Promise<OrderView> {
    const order = await this.getForUser(user, orderId);
    if (order.customerId !== user.id) throw new NotFoundException();
    if (order.state !== 'Draft' && order.state !== 'AwaitingPayment') {
      throw new ConflictException({ error: 'not_cancellable', message: 'This order is already paid. Contact support to cancel it.' });
    }
    return this.transition(orderId, 'Cancelled', { kind: 'customer', userId: user.id });
  }

  /** IDs of orders that have been in `state` since before `olderThan`, oldest first. For expiry jobs. */
  async staleIds(state: OrderState, olderThan: Date, limit = 200): Promise<string[]> {
    const rows = await this.db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.state, state), lt(orders.updatedAt, olderThan)))
      .orderBy(asc(orders.updatedAt))
      .limit(limit);
    return rows.map((r) => r.id);
  }

  /** Cancels drafts older than DRAFT_TTL_MS. Returns how many were cancelled. */
  async expireDrafts(): Promise<number> {
    const cutoff = new Date(this.clock.now().getTime() - DRAFT_TTL_MS);
    let cancelled = 0;
    for (const id of await this.staleIds('Draft', cutoff)) {
      if (await this.cancelIfUnchanged(id, 'Draft', { kind: 'system', block: 'orders' }, 'Not paid within 24 hours')) cancelled++;
    }
    return cancelled;
  }

  /**
   * Cancels on behalf of the system unless the order moved on meanwhile (the customer paid or cancelled it
   * themselves, or another instance got there first). Returns whether this call cancelled it.
   */
  async cancelIfUnchanged(orderId: string, expected: OrderState, actor: OrderActor, reason: string): Promise<boolean> {
    try {
      const current = await this.find(orderId);
      if (current?.state !== expected) return false;
      // Applied to the row just read: if it changes before the write, the version check rejects it.
      await this.apply(current, 'Cancelled', actor, reason);
      return true;
    } catch (err) {
      if (err instanceof ConflictException) return false;
      throw err;
    }
  }

  /** Called by the pricing/payments flow once a quote is accepted: stores the total and waits for payment. */
  async awaitPayment(orderId: string, total: Money, actor: OrderActor): Promise<OrderView> {
    return this.transition(orderId, 'AwaitingPayment', actor, undefined, { totalMinor: total.amountMinor, currency: total.currency });
  }

  /**
   * The only way an order changes state. Checks the state machine, then compare-and-sets on
   * the current state and version, so concurrent attempts (two lockers, a double webhook) cannot both succeed.
   */
  async transition(
    orderId: string,
    to: OrderState,
    actor: OrderActor,
    reason?: string,
    extra: Partial<Pick<OrderRow, 'totalMinor' | 'currency'>> = {},
  ): Promise<OrderView> {
    const current = await this.find(orderId);
    if (!current) throw new NotFoundException();
    return this.apply(current, to, actor, reason, extra);
  }

  private async apply(
    current: OrderRow,
    to: OrderState,
    actor: OrderActor,
    reason?: string,
    extra: Partial<Pick<OrderRow, 'totalMinor' | 'currency'>> = {},
    door?: { name: string; holder: string },
  ): Promise<OrderView> {
    const orderId = current.id;
    const from = current.state as OrderState;
    if (!canTransition(from, to, current.fulfilment as FulfilmentMethod)) throw new InvalidTransitionError(from, to);

    const now = this.clock.now();
    return this.db.transaction(async (tx) => {
      if (to === 'Ready' && current.fulfilment === 'locker' && actor.kind === 'system' && actor.block === 'orders' && this.config.simulatedQueue && this.config.devPayments) {
        if (!current.stationId) throw new NoSimulatedLocker();
        // Keep the reservation, Ready transition and outbox write in one transaction.
        await tx.execute(sql`select pg_advisory_xact_lock(17113, hashtext(${current.stationId}))`);
        const held = await tx.select({ reason: orderStateHistory.reason }).from(orders)
          .innerJoin(orderStateHistory, eq(orders.id, orderStateHistory.orderId))
          .where(and(eq(orders.stationId, current.stationId), eq(orders.fulfilment, 'locker'),
            inArray(orders.state, ['Ready', 'SupportRequired']), eq(orderStateHistory.toState, 'Ready')));
        const locker = availableLocker(orderId, held.map((item) => item.reason));
        if (!locker) throw new NoSimulatedLocker();
        reason = `Packed in locker ${locker.lockerId}; QR ${locker.qrPayload}`;
      }
      const [updated] = await tx
        .update(orders)
        .set({ state: to, version: current.version + 1, updatedAt: now, ...extra })
        .where(and(eq(orders.id, orderId), eq(orders.state, from), eq(orders.version, current.version)))
        .returning();
      if (!updated) throw new ConflictException({ error: 'concurrent_update', message: 'The order changed while this was being processed. Reload and try again.' });
      // Consume in the state transaction so a bad or expired nonce rolls back collection.
      if (door && (current.updatedAt <= this.lockerCutoff() || !(await this.leases.consumeOnce(tx, door.name, door.holder)))) throw new ConflictException();
      await tx.insert(orderStateHistory).values({ id: newId('osh'), orderId, fromState: from, toState: to, actor, reason: reason ?? null, at: now });
      await this.outbox.append<OrderEvent>(tx, {
        type: 'orders.OrderStateChanged',
        version: 1,
        aggregateId: orderId,
        payload: { orderId, from, to, actor, ...(reason ? { reason } : {}) },
      });
      return toView(updated);
    });
  }

  private async find(orderId: string): Promise<OrderRow | undefined> {
    const [row] = await this.db.select().from(orders).where(eq(orders.id, orderId));
    return row;
  }
}

function toView(r: OrderRow): OrderView {
  return {
    id: r.id,
    kind: (r.kind as OrderView['kind']) ?? 'document',
    photo: (r.item as OrderView['photo']) ?? null,
    reference: r.reference,
    customerId: r.customerId,
    documentId: r.documentId,
    settings: r.settings as PrintSettings,
    pages: r.pages,
    fulfilment: r.fulfilment as FulfilmentMethod,
    stationId: r.stationId,
    state: r.state as OrderState,
    total: r.totalMinor != null && r.currency ? { amountMinor: r.totalMinor, currency: r.currency as Money['currency'] } : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

import type { OrderStateChanged } from '@papperdash/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotificationsService } from '../src/blocks/notifications/index.js';
import { OrdersService } from '../src/blocks/orders/index.js';
import { StationsService } from '../src/blocks/stations/index.js';
import { leases } from '../src/platform/platform.schema.js';
import { Leases } from '../src/platform/leases.js';
import { Outbox } from '../src/platform/events.js';
import { readyDocument, signUp, startHarness, STATION, testDatabase, type Harness } from './harness.js';

let h: Harness;
let database: Awaited<ReturnType<typeof testDatabase>>;
const boot = () => startHarness({ sharedDb: database.db, config: { devPayments: true, simulatedQueue: true } });
beforeAll(async () => {
  database = await testDatabase();
  h = await boot();
  await h.app.get(StationsService).upsert(STATION.id, { name: 'Simulator', address: 'Testgatan 1', city: 'Lund', active: true, lockers: true });
});
afterAll(async () => {
  await h.close();
  await database.close();
});

async function checkout(fulfilment: 'locker' | 'walk-up' | 'delivery', stationId?: string, tag = '') {
  const { token } = await signUp(h, `queue-${fulfilment}${tag}@example.se`);
  const documentId = await readyDocument(h, token, 3);
  const auth = `Bearer ${token}`;
  const order = await h.http().post('/v1/orders').set('Authorization', auth).send({ documentId, settings: { copies: 1 }, fulfilment, ...(stationId ? { stationId } : {}) }).expect(201);
  const id = order.body.id as string;
  const payment = await h.http().post(`/v1/orders/${id}/checkout`).set('Authorization', auth).expect(200);
  expect(payment.body.provider).toBe('dev');
  return {
    id,
    token,
    pay: async () => {
      await h.http().post(`${payment.body.checkoutUrl}/pay`).expect(303);
      await h.flush();
    },
    states: async () => (await h.app.get(OrdersService).history(id)).map((row) => row.toState),
    history: async () => h.app.get(OrdersService).history(id),
  };
}

describe('simulated queue through checkout and the outbox', () => {
  it('records one queue admission even when a second event reports the same payment', async () => {
    const order = await checkout('locker', STATION.id);
    await order.pay();
    const expected = ['AwaitingPayment', 'Paid', 'Queued', 'Printing', 'Printed', 'Ready'];
    expect(await order.states()).toEqual(expected);

    // A fresh event ID exercises the subscriber even with outbox deduplication.
    await h.db.transaction((tx) =>
      h.app.get(Outbox).append<OrderStateChanged>(tx, {
        type: 'orders.OrderStateChanged',
        version: 1,
        aggregateId: order.id,
        payload: { orderId: order.id, from: 'AwaitingPayment', to: 'Paid', actor: { kind: 'system', block: 'payments' } },
      }),
    );
    await h.flush();
    expect(await order.states()).toEqual(expected);
    expect((await order.history()).at(-1)?.reason).toMatch(/Packed in locker L-\d+; QR papperdash:\/\/collect\//);
  });

  it('collects an uploaded paid PDF through the local kiosk bridge exactly once', async () => {
    const order = await checkout('locker', STATION.id, '-bridge');
    await order.pay();
    const ready = ['AwaitingPayment', 'Paid', 'Queued', 'Printing', 'Printed', 'Ready'];
    expect(await order.states()).toEqual(ready);
    const core = await h.app.getUrl();
    const moduleUrl = new URL('../../../apps/web/station/pickup.mjs', import.meta.url);
    const { pickupServer } = await import(moduleUrl.href);
    // Only redirect the sandbox port. All requests reach the running Nest app.
    const bridge = pickupServer(
      { station: STATION.id, key: STATION.key, order: order.id },
      (url: string, init: RequestInit) => fetch(core + new URL(url).pathname, init),
    );
    try {
      await new Promise<void>((resolve, reject) => {
        bridge.once('error', reject);
        bridge.listen(0, '127.0.0.1', resolve);
      });
      const origin = 'http://127.0.0.1:' + bridge.address().port;
      const html = await (await fetch(origin)).text();
      const cycle = html.match(/nonce="([^"]+)"/)?.[1];
      if (!cycle) throw new Error('Missing kiosk cycle');
      const post = (path: string) => fetch(origin + path, {
        method: 'POST', headers: { origin, 'x-cycle': cycle },
      });
      const { approval } = await (await post('/challenge')).json() as { approval: string };
      expect(await (await post('/claim')).json()).toEqual({ pending: true });
      await h.http().post('/v1/auth/qr/approve').set('Authorization', 'Bearer ' + order.token)
        .send({ token: new URL(approval).hash.slice(2) }).expect(200);
      expect(await (await post('/claim')).json()).toEqual({ approved: true });
      expect(await (await post('/open')).json()).toEqual({ lockerId: expect.stringMatching(/^L-\d{2}$/) });
      expect(await order.states()).toEqual(ready);
      expect(await (await post('/close')).json()).toEqual({ collected: true });
      expect((await post('/close')).status).toBe(410);
      await h.flush();
      expect(await order.states()).toEqual([...ready, 'Collected', 'Completed']);
    } finally {
      bridge.close();
    }
  });

  it('requires QR station sign-in and a matching single-use door closure', async () => {
    const order = await checkout('locker', STATION.id, '-qr');
    await order.pay();
    const st = (r: ReturnType<ReturnType<Harness['http']>['get']>) => r.set('x-station-id', STATION.id).set('x-station-key', STATION.key);
    const session = async (phone: string) => {
      const qr = await st(h.http().post('/v1/auth/qr/challenges')).expect(201);
      await h.http().post('/v1/auth/qr/approve').set('Authorization', `Bearer ${phone}`).send({ token: qr.body.qrUrl.split('/').pop() }).expect(200);
      const claim = await st(h.http().get(`/v1/auth/qr/challenges/${qr.body.id}`)).expect(200);
      return claim.body.token as string;
    };
    const door = (token: string, action: string, app = h) => st(app.http().post(`/v1/orders/${order.id}/simulator/${action}`)).set('Authorization', `Bearer ${token}`);
    await door(order.token, 'open').expect(403);
    const other = await signUp(h, 'other-qr@example.se');
    await door(await session(other.token), 'open').expect(404);
    const token = await session(order.token);
    const peer = await boot();
    try {
      const opened = await door(token, 'open').expect(200);
      expect(opened.body.lockerId).toMatch(/^L-\d{2}$/);
      const recovery = peer.app.get(OrdersService);
      const doorRows = async () => (await h.db.select({ name: leases.name }).from(leases))
        .filter((row) => row.name.startsWith(`sim-door:${order.id}:`));
      await recovery.recoverSimulations();
      expect(await doorRows()).toHaveLength(1);
      await door(token, 'open', peer).expect(409);
      await door(token, 'close', peer).send({ nonce: 'wrong' }).expect(409);
      expect((await order.states()).at(-1)).toBe('Ready');

      h.clock.advance(60_000);
      peer.clock.advance(60_000);
      await door(token, 'close', peer).send({ nonce: opened.body.nonce }).expect(409);
      await Promise.all([recovery.recoverSimulations(), h.app.get(OrdersService).recoverSimulations()]);
      expect(await doorRows()).toHaveLength(0);
      expect((await order.states()).at(-1)).toBe('Ready');
      await door(token, 'close', peer).send({ nonce: opened.body.nonce }).expect(409);
      const renewed = await door(token, 'open', peer).expect(200);
      expect(renewed.body.nonce).not.toBe(opened.body.nonce);
      await door(token, 'close').send({ nonce: opened.body.nonce }).expect(409);
      await door(token, 'close').send({ nonce: renewed.body.nonce }).expect(200);
      await door(token, 'close', peer).send({ nonce: renewed.body.nonce }).expect(409);
      expect((await order.states()).slice(-2)).toEqual(['Collected', 'Completed']);
      expect(JSON.stringify(await order.history())).not.toContain(renewed.body.nonce);
    } finally {
      await peer.close();
    }
  });

  it('bounds abandoned cycle cleanup and preserves unrelated expired leases', async () => {
    const manager = h.app.get(Leases);
    const names = Array.from({ length: 101 }, (_, index) => `sim-door:abandoned:${index}`);
    await h.db.insert(leases).values([...names, 'unrelated-test-job'].map((name) => ({
      name, holder: 'test', expiresAt: h.clock.now(),
    })));
    expect(await manager.pruneExpiredDoorCycles()).toBe(100);
    expect(await manager.pruneExpiredDoorCycles()).toBe(1);
    expect(await manager.pruneExpiredDoorCycles()).toBe(0);
    const remaining = await h.db.select({ name: leases.name }).from(leases);
    expect(remaining).toContainEqual({ name: 'unrelated-test-job' });
  });

  it('assigns distinct lockers under competing recovery and reuses a collected slot', async () => {
    const stations = h.app.get(StationsService);
    const orders = h.app.get(OrdersService);
    const id = 'capacity-test';
    const station = { name: 'Simulator', address: 'Testgatan 3', city: 'Lund', lockers: true };
    await stations.upsert(id, { ...station, active: true });
    const first = await checkout('locker', id, '-a');
    const second = await checkout('locker', id, '-b');
    await stations.upsert(id, { ...station, active: false });
    await first.pay();
    await second.pay();
    await stations.upsert(id, { ...station, active: true });
    await Promise.all([orders.recoverSimulations(), orders.recoverSimulations()]);
    const slot = async (order: typeof first) => (await order.history()).at(-1)?.reason?.split(';')[0];
    const slots = [await slot(first), await slot(second)];
    expect([...slots].sort()).toEqual(['Packed in locker L-01', 'Packed in locker L-02']);
    await orders.transition(first.id, 'Collected', { kind: 'system', block: 'orders' });
    const third = await checkout('locker', id, '-c');
    await third.pay();
    expect(await slot(third)).toBe(slots[0]);
    expect(await slot(second)).toBe(slots[1]);
  });

  it('simulates print, pack and courier delivery to completion', async () => {
    const order = await checkout('delivery');
    await order.pay();
    expect(await order.states()).toEqual([
      'AwaitingPayment', 'Paid', 'Queued', 'Printing', 'Printed',
      'ReadyForCourier', 'OutForDelivery', 'Delivered', 'Completed',
    ]);
  });

  it('rechecks station availability after checkout starts', async () => {
    const stations = h.app.get(StationsService);
    const id = 'lund-closing';
    const station = { name: 'Test station', address: 'Testgatan 2', city: 'Lund', lockers: false };
    await stations.upsert(id, { ...station, active: true });
    const order = await checkout('walk-up', id);
    await stations.upsert(id, { ...station, active: false });
    await order.pay();
    expect(await order.states()).toEqual(['AwaitingPayment', 'Paid']);
    const orders = h.app.get(OrdersService);
    await orders.recoverSimulations();
    expect(await order.states()).toEqual(['AwaitingPayment', 'Paid']);
    await stations.upsert(id, { ...station, active: true });
    const actor = { kind: 'system', block: 'orders' } as const;
    await orders.transition(order.id, 'Queued', actor);
    await orders.transition(order.id, 'Printing', actor);

    // Rebuild the app and event bus without replaying the payment or reseeding stations.
    const stoppedAt = h.clock.now().getTime();
    await h.close();
    h = await boot();
    // With polling disabled the previous test relay leaves its 60-second lease behind.
    // Let the new instance acquire it before flushing persisted events.
    h.clock.advance(stoppedAt - h.clock.now().getTime() + 60_001);
    const restarted = h.app.get(OrdersService);
    await Promise.all([restarted.recoverSimulations(), restarted.recoverSimulations()]);
    await h.flush();
    await restarted.recoverSimulations();
    expect(await order.states()).toEqual(['AwaitingPayment', 'Paid', 'Queued', 'Printing', 'Printed', 'Collected', 'Completed']);
  });

  it('escalates once at 48 hours and keeps the unclaimed locker reserved', async () => {
    const id = 'hold-test';
    const stations = h.app.get(StationsService);
    const orders = h.app.get(OrdersService);
    const station = { name: 'Simulator', address: 'Testgatan 4', city: 'Lund', lockers: true };
    await stations.upsert(id, { ...station, active: true });
    const waiting = await checkout('locker', id, '-hold');
    await waiting.pay();
    expect((await waiting.history()).at(-1)?.reason).toContain('Packed in locker L-01');
    await stations.upsert(id, { ...station, active: false });
    const notifications = h.app.get(NotificationsService);
    const messages = () => h.email.sent.filter((mail) => mail.to === 'queue-locker-hold@example.se' && /reminder|påminnelse/i.test(mail.subject));
    const hour = 3600000;
    h.clock.advance(24 * hour - 1);
    await notifications.remindPickups();
    expect(messages()).toHaveLength(0);
    h.clock.advance(1);
    await Promise.all([notifications.remindPickups(), notifications.remindPickups()]);
    expect(messages()).toHaveLength(1);
    h.clock.advance(20 * hour);
    await notifications.remindPickups();
    await notifications.remindPickups();
    expect(messages()).toHaveLength(2);
    expect(messages()[1]?.subject).toMatch(/final|sista/i);
    expect(messages()[1]?.text).toMatch(/Swedish time|svensk tid/);
    expect(messages()[1]?.text).not.toContain('notes.pdf');
    h.clock.advance(4 * hour - 1);
    await orders.recoverSimulations();
    expect((await waiting.states()).at(-1)).toBe('Ready');
    h.clock.advance(1);
    await Promise.all([orders.recoverSimulations(), orders.recoverSimulations()]);
    await h.flush();
    await orders.recoverSimulations();
    await notifications.remindPickups();
    expect(messages()).toHaveLength(2);
    expect(await waiting.states()).toEqual(['AwaitingPayment', 'Paid', 'Queued', 'Printing', 'Printed', 'Ready', 'SupportRequired']);

    await stations.upsert(id, { ...station, active: true });
    const next = await checkout('locker', id, '-after-hold');
    await next.pay();
    expect((await next.history()).at(-1)?.reason).toContain('Packed in locker L-02');
  });
});

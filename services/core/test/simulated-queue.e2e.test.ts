import type { OrderStateChanged } from '@papperdash/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OrdersService } from '../src/blocks/orders/index.js';
import { StationsService } from '../src/blocks/stations/index.js';
import { Outbox } from '../src/platform/events.js';
import { readyDocument, signUp, startHarness, STATION, type Harness } from './harness.js';

let h: Harness;
beforeAll(async () => {
  h = await startHarness({ config: { devPayments: true, simulatedQueue: true } });
});
afterAll(async () => {
  await h.close();
});

async function checkout(fulfilment: 'locker' | 'walk-up', stationId: string) {
  const { token } = await signUp(h, `queue-${fulfilment}@example.se`);
  const documentId = await readyDocument(h, token, 3);
  const auth = `Bearer ${token}`;
  const order = await h.http().post('/v1/orders').set('Authorization', auth).send({ documentId, settings: { copies: 1 }, fulfilment, stationId }).expect(201);
  const id = order.body.id as string;
  const payment = await h.http().post(`/v1/orders/${id}/checkout`).set('Authorization', auth).expect(200);
  expect(payment.body.provider).toBe('dev');
  return {
    id,
    pay: async () => {
      await h.http().post(`${payment.body.checkoutUrl}/pay`).expect(303);
      await h.flush();
    },
    states: async () => (await h.app.get(OrdersService).history(id)).map((row) => row.toState),
  };
}

describe('simulated queue through checkout and the outbox', () => {
  it('records one queue admission even when a second event reports the same payment', async () => {
    const order = await checkout('locker', STATION.id);
    await order.pay();
    const expected = ['AwaitingPayment', 'Paid', 'Queued'];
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
  });

  it('rechecks station availability after checkout starts', async () => {
    const stations = h.app.get(StationsService);
    const id = 'lund-closing';
    const station = { name: 'Test station', address: 'Testgatan 2', city: 'Lund', lockers: false };
    await stations.upsert(id, { ...station, active: true });
    const order = await checkout('walk-up', id);
    await stations.upsert(id, { ...station, active: false });
    await order.pay();
    const orders = h.app.get(OrdersService);
    await orders.tickSimulator();
    expect(await order.states()).toEqual(['AwaitingPayment', 'Paid']);

    await stations.upsert(id, { ...station, active: true });
    await orders.tickSimulator();
    expect(await order.states()).toEqual(['AwaitingPayment', 'Paid', 'Queued']);
    await orders.tickSimulator();
    await stations.upsert(id, { ...station, active: false });
    await orders.tickSimulator();
    expect(await order.states()).toEqual(['AwaitingPayment', 'Paid', 'Queued', 'Printing']);

    await stations.upsert(id, { ...station, active: true });
    await orders.tickSimulator();
    await orders.tickSimulator();
    await h.flush();
    expect(await order.states()).toEqual(['AwaitingPayment', 'Paid', 'Queued', 'Printing', 'Printed']);
  });
});

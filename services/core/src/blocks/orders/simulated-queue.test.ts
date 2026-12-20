import { describe, expect, it, vi } from 'vitest';
import { routePaidOrder } from './simulated-queue.js';

describe('simulated station queue', () => {
  it('ignores a replay after the first enqueue', async () => {
    const order = { state: 'Paid', stationId: 'lund', fulfilment: 'locker' };
    const check = vi.fn(async () => null);
    const enqueue = vi.fn(async () => {
      order.state = 'Queued';
    });
    const run = () => routePaidOrder(async () => order, check, enqueue);
    await run();
    await run();
    expect(check).toHaveBeenCalledWith('lund', 'locker');
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('leaves unavailable and unassigned station orders untouched, but routes delivery', async () => {
    const enqueue = vi.fn(async () => undefined);
    for (const [stationId, fulfilment] of [['lund', 'walk-up'], [null, 'locker'], ['lund', 'delivery']] as const) {
      await routePaidOrder(
        async () => ({ state: 'Paid', stationId, fulfilment }),
        async () => (fulfilment === 'walk-up' ? { error: 'station_unavailable' } : null),
        enqueue,
      );
    }
    expect(enqueue).toHaveBeenCalledTimes(1);
  });
});

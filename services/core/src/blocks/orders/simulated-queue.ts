import type { FulfilmentMethod } from '@papperdash/contracts';

interface Candidate {
  state: string;
  stationId: string | null;
  fulfilment: string;
}

// The persisted Queued order is the job. The caller must compare-and-set the
// exact Paid version read here, including when a duplicate event races us.
export async function routePaidOrder<T extends Candidate>(
  read: () => Promise<T | undefined>,
  problemFor: (id: string, method: FulfilmentMethod) => Promise<unknown>,
  enqueue: (order: T) => Promise<void>,
): Promise<void> {
  const order = await read();
  if (order?.state !== 'Paid') return;
  if (order.fulfilment === 'delivery') return enqueue(order);
  if (!order.stationId || (order.fulfilment !== 'locker' && order.fulfilment !== 'walk-up')) return;
  if (await problemFor(order.stationId, order.fulfilment)) return;
  await enqueue(order);
}

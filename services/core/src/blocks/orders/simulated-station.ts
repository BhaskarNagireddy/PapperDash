import type { FulfilmentMethod, OrderState } from '@papperdash/contracts';

export interface SimulatedStep {
  to: OrderState;
  reason: string;
}

/**
 * Test-mode virtual station: print -> pack -> locker QR / courier delivery.
 * Locker orders stop at Ready so collection still requires the QR code;
 * walk-up and delivery are simulated through to Completed.
 */
export function simulatedStationPlan(
  fulfilment: FulfilmentMethod,
  locker: { lockerId: string; qrPayload: string },
): SimulatedStep[] {
  const printAndPack: SimulatedStep[] = [
    { to: 'Queued', reason: 'Simulated station queue' },
    { to: 'Printing', reason: 'Simulated printer started' },
    { to: 'Printed', reason: 'Simulated print finished and packed' },
  ];
  if (fulfilment === 'locker') {
    return [
      ...printAndPack,
      { to: 'Ready', reason: `Packed in locker ${locker.lockerId}; QR ${locker.qrPayload}` },
    ];
  }
  if (fulfilment === 'delivery') {
    return [
      ...printAndPack,
      { to: 'ReadyForCourier', reason: 'Packed and waiting for simulated courier' },
      { to: 'OutForDelivery', reason: 'Simulated courier collected the parcel' },
      { to: 'Delivered', reason: 'Simulated courier delivered the parcel' },
      { to: 'Completed', reason: 'Simulated delivery complete' },
    ];
  }
  return [
    ...printAndPack,
    { to: 'Collected', reason: 'Simulated walk-up collection' },
    { to: 'Completed', reason: 'Simulated walk-up order complete' },
  ];
}

export function simulatedLocker(orderId: string): { lockerId: string; qrPayload: string } {
  let hash = 0;
  for (const ch of orderId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const lockerId = `L-${String((hash % 24) + 1).padStart(2, '0')}`;
  return { lockerId, qrPayload: `papperdash://collect/${orderId}/${lockerId}` };
}

// Read existing simulator reservations, including those created before capacity checks.
// Unknown occupancy must stop assignment until the test station is reconciled.
export function availableLocker(orderId: string, reasons: (string | null)[]) {
  const occupied = new Set<string>();
  for (const reason of reasons) {
    const id = /^Packed in locker (L-(?:0[1-9]|1[0-9]|2[0-4])); QR /.exec(reason ?? '')?.[1];
    if (!id || occupied.has(id)) return null;
    occupied.add(id);
  }
  for (let slot = 1; slot <= 24; slot++) {
    const lockerId = `L-${String(slot).padStart(2, '0')}`;
    if (!occupied.has(lockerId)) return { lockerId, qrPayload: `papperdash://collect/${orderId}/${lockerId}` };
  }
  return null;
}

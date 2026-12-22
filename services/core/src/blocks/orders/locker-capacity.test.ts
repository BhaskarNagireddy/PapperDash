import { expect, it } from 'vitest';
import { availableLocker } from './simulated-station.js';

it('holds a new parcel when full or occupancy is ambiguous', () => {
  const reasons: string[] = [];
  for (let i = 0; i < 24; i++) {
    const slot = availableLocker(String(i), reasons);
    expect(slot).not.toBeNull();
    reasons.push(`Packed in locker ${slot!.lockerId}; QR ${slot!.qrPayload}`);
  }
  expect(availableLocker('waiting', reasons)).toBeNull();
  reasons.splice(9, 1);
  expect(availableLocker('waiting', reasons)?.lockerId).toBe('L-10');
  expect(availableLocker('waiting', [null])).toBeNull();
  expect(availableLocker('waiting', [reasons[0]!, reasons[0]!])).toBeNull();
});

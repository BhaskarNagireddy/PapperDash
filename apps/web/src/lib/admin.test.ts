import type { OrderView } from '@papperdash/contracts';
import { describe, expect, it } from 'vitest';
import { adminOrdersPath, filterAdminOrders, isOrderState } from './admin';

const order = (patch: Partial<OrderView>): OrderView => ({
  id: 'ord_1',
  kind: 'document',
  photo: null,
  reference: 'PD-AAAA11',
  customerId: 'usr_1',
  documentId: 'doc_1',
  settings: { colour: 'bw', duplex: false, copies: 1, paperSize: 'A4' },
  pages: 2,
  fulfilment: 'locker',
  stationId: 'lund-1',
  state: 'Paid',
  total: { amountMinor: 1600, currency: 'SEK' },
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
  ...patch,
});

describe('admin orders', () => {
  it('builds the staff endpoint with an optional exact state filter', () => {
    expect(adminOrdersPath('')).toBe('/admin/orders');
    expect(adminOrdersPath('Ready')).toBe('/admin/orders?state=Ready');
    expect(isOrderState('Ready')).toBe(true);
    expect(isOrderState('ready')).toBe(false);
  });

  it('searches reference, kind and photo spec case-insensitively', () => {
    const orders = [
      order({}),
      order({
        id: 'ord_2',
        kind: 'photo',
        reference: 'PD-BBBB22',
        photo: { size: '13x18', finish: 'matte', quantity: 5, crop: { x: 0, y: 0, width: 1, height: 1 }, fulfilment: 'delivery' },
        fulfilment: 'delivery',
        stationId: null,
      }),
    ];
    expect(filterAdminOrders(orders, '')).toHaveLength(2);
    expect(filterAdminOrders(orders, 'bbbb').map((o) => o.id)).toEqual(['ord_2']);
    expect(filterAdminOrders(orders, '13x18 matte').map((o) => o.id)).toEqual(['ord_2']);
    expect(filterAdminOrders(orders, 'nothing')).toEqual([]);
  });
});

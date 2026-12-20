import { ORDER_STATES, type OrderState, type OrderView } from '@papperdash/contracts';

/** The staff order-list endpoint, optionally filtered server-side by one exact state. */
export function adminOrdersPath(state: OrderState | ''): string {
  return state ? `/admin/orders?state=${encodeURIComponent(state)}` : '/admin/orders';
}

export const isOrderState = (value: string): value is OrderState => (ORDER_STATES as readonly string[]).includes(value);

/** Client-side search over the loaded page: reference, id, kind, customer and photo size. */
export function filterAdminOrders(orders: readonly OrderView[], query: string): OrderView[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...orders];
  return orders.filter((o) =>
    [o.reference, o.id, o.kind, o.customerId, o.state, o.fulfilment, o.photo?.size ?? '', o.photo?.finish ?? '']
      .join(' ')
      .toLowerCase()
      .includes(q),
  );
}

'use client';

import { ORDER_STATES, ORDER_STATE_LABELS, type Locale, type OrderState, type OrderView } from '@papperdash/contracts';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Notice } from '@/components/forms/Field';
import forms from '@/components/forms/forms.module.css';
import { Button, ButtonLink } from '@/components/ui/Button';
import { StatusChip } from '@/components/ui/StatusChip';
import type { Messages } from '@/i18n/en';
import { api, ApiError } from '@/lib/api';
import { adminOrdersPath, filterAdminOrders, isOrderState } from '@/lib/admin';
import { fill } from '@/lib/errors';
import { formatMoney, formatTime } from '@/lib/money';
import styles from './admin.module.css';

type T = Messages['admin'];
type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; orders: OrderView[] }
  | { kind: 'unauthenticated' }
  | { kind: 'forbidden' }
  | { kind: 'error' };

/**
 * Minimal staff console: the role-gated GET /v1/admin/orders list with a server-side state
 * filter and client-side search. A 401 asks for a staff sign-in and a 403 explains the
 * account lacks staff access — neither leaks order data, matching the backend's gating.
 */
export function AdminOrders({ locale, t }: { locale: Locale; t: T }) {
  const [stateFilter, setStateFilter] = useState<OrderState | ''>('');
  const [query, setQuery] = useState('');
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });

  const refresh = useCallback(async (state: OrderState | '') => {
    setLoad({ kind: 'loading' });
    try {
      const { orders } = await api<{ orders: OrderView[] }>(adminOrdersPath(state));
      setLoad({ kind: 'ready', orders });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setLoad({ kind: 'unauthenticated' });
      else if (err instanceof ApiError && err.status === 403) setLoad({ kind: 'forbidden' });
      else setLoad({ kind: 'error' });
    }
  }, []);

  useEffect(() => {
    void refresh(stateFilter);
  }, [refresh, stateFilter]);

  const visible = useMemo(() => (load.kind === 'ready' ? filterAdminOrders(load.orders, query) : []), [load, query]);
  const fulfilmentLabel = (o: OrderView) => (o.fulfilment === 'locker' ? t.locker : o.fulfilment === 'delivery' ? t.delivery : t.walkUp);

  if (load.kind === 'unauthenticated') {
    return (
      <div className={styles.panel}>
        <h2 className="heading">{t.signInTitle}</h2>
        <p>{t.signInBody}</p>
        <div className={forms.actions}>
          <ButtonLink href={`/${locale}/login?next=/${locale}/admin`}>{t.signIn}</ButtonLink>
        </div>
      </div>
    );
  }
  if (load.kind === 'forbidden') {
    return (
      <div className={styles.panel}>
        <h2 className="heading">{t.forbiddenTitle}</h2>
        <p>{t.forbiddenBody}</p>
      </div>
    );
  }

  return (
    <div className={styles.console}>
      <div className={styles.toolbar}>
        <div className={styles.toolField}>
          <label htmlFor="admin-state" className={forms.label}>
            {t.stateFilter}
          </label>
          <select
            id="admin-state"
            className={forms.input}
            value={stateFilter}
            onChange={(e) => setStateFilter(isOrderState(e.target.value) ? e.target.value : '')}
          >
            <option value="">{t.allStates}</option>
            {ORDER_STATES.map((state) => (
              <option key={state} value={state}>
                {ORDER_STATE_LABELS[state][locale]}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.toolField}>
          <label htmlFor="admin-search" className={forms.label}>
            {t.search}
          </label>
          <input
            id="admin-search"
            className={forms.input}
            type="search"
            autoComplete="off"
            placeholder={t.searchHint}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Button variant="secondary" onClick={() => void refresh(stateFilter)}>
          {t.refresh}
        </Button>
      </div>

      <div aria-live="polite">
        {load.kind === 'loading' ? (
          <p className="muted">{t.loading}</p>
        ) : load.kind === 'error' ? (
          <>
            <Notice tone="error">{t.errorTitle}</Notice>
            <div className={forms.actions}>
              <Button variant="secondary" onClick={() => void refresh(stateFilter)}>
                {t.retry}
              </Button>
            </div>
          </>
        ) : visible.length === 0 ? (
          <p className="muted">{load.orders.length === 0 && !stateFilter ? t.empty : t.emptyFiltered}</p>
        ) : (
          <>
            <p className="small muted">{fill(t.count, { count: String(visible.length) })}</p>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">{t.reference}</th>
                    <th scope="col">{t.kind}</th>
                    <th scope="col">{t.state}</th>
                    <th scope="col">{t.fulfilment}</th>
                    <th scope="col">{t.total}</th>
                    <th scope="col">{t.created}</th>
                    <th scope="col">{t.customer}</th>
                    <th scope="col">
                      <span className={styles.srOnly}>{t.open}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((order) => (
                    <tr key={order.id}>
                      <th scope="row" className={styles.reference}>
                        {order.reference}
                      </th>
                      <td>
                        {order.kind === 'photo' && order.photo
                          ? `${t.photo} · ${fill(t.photoSpec, {
                              size: order.photo.size.replace('x', ' × '),
                              finish: order.photo.finish === 'glossy' ? t.glossy : t.matte,
                              quantity: String(order.photo.quantity),
                            })}`
                          : t.document}
                      </td>
                      <td>
                        <StatusChip state={order.state} locale={locale} />
                      </td>
                      <td>{fulfilmentLabel(order)}</td>
                      <td className={styles.numeric}>{order.total ? formatMoney(order.total, locale) : '—'}</td>
                      <td>{formatTime(order.createdAt, locale)}</td>
                      <td className={styles.mono}>{order.customerId}</td>
                      <td>
                        <Link href={`/${locale}/orders/${order.id}`} className={styles.openLink}>
                          {t.open}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

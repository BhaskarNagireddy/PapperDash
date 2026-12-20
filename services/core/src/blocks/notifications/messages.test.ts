import { describe, expect, it } from 'vitest';
import { ORDER_EMAIL_KINDS, orderEmail } from './messages.js';

const input = { reference: 'PD-7K3M9Q', orderUrl: 'https://papperdash.test/sv/orders/ord_1', amount: { amountMinor: 1600, currency: 'SEK' } as const };

describe('orderEmail', () => {
  it('renders every kind in Swedish and English with the reference and link', () => {
    for (const kind of ORDER_EMAIL_KINDS) {
      for (const locale of ['sv', 'en'] as const) {
        const msg = orderEmail(kind, locale, { ...input, fullRefund: true });
        expect(msg.subject).toContain('PD-7K3M9Q');
        expect(msg.text).toContain('PD-7K3M9Q');
        expect(msg.text).toContain(input.orderUrl);
        expect(msg.html).toContain(`href="${input.orderUrl}"`);
      }
    }
    expect(orderEmail('paid', 'sv', input).subject).toMatch(/betald/);
    expect(orderEmail('ready', 'sv', input).subject).toMatch(/redo att hämta/);
    expect(orderEmail('out-for-delivery', 'en', input).subject).toMatch(/out for delivery/);
    expect(orderEmail('refunded', 'en', { ...input, fullRefund: false }).text).toMatch(/refunded/);
  });

  it('formats amounts per locale and distinguishes full from partial refunds', () => {
    expect(orderEmail('paid', 'sv', input).text).toContain('16,00');
    expect(orderEmail('paid', 'en', input).text).toContain('16.00');
    expect(orderEmail('refunded', 'sv', { ...input, fullRefund: true }).text).toMatch(/hela beloppet/);
    expect(orderEmail('refunded', 'sv', { ...input, fullRefund: false }).text).not.toMatch(/hela beloppet/);
  });

  it('escapes HTML in interpolated values', () => {
    const msg = orderEmail('paid', 'en', { reference: 'PD-<script>', orderUrl: 'https://x.test/?a=1&b="2"' });
    expect(msg.html).not.toContain('<script>');
    expect(msg.html).toContain('&lt;script&gt;');
    expect(msg.html).toContain('a=1&amp;b=&quot;2&quot;');
  });
});

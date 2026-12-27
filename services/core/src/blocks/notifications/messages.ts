import type { Locale, Money } from '@papperdash/contracts';

/** The order emails a customer gets. Templates carry the order reference and amounts only — never file names or contents. */
export const ORDER_EMAIL_KINDS = ['paid', 'ready', 'pickup-24', 'pickup-44', 'out-for-delivery', 'refunded'] as const;
export type OrderEmailKind = (typeof ORDER_EMAIL_KINDS)[number];

export interface OrderEmailInput {
  pickupDeadline?: Date;
  reference: string;
  orderUrl: string;
  /** Order total for `paid`; refunded amount for `refunded`. */
  amount?: Money | null;
  /** Refunds only: whether the whole payment came back. */
  fullRefund?: boolean;
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function formatMoney(locale: Locale, money: Money): string {
  return new Intl.NumberFormat(locale === 'sv' ? 'sv-SE' : 'en-GB', { style: 'currency', currency: money.currency }).format(money.amountMinor / 100);
}

interface Copy {
  subject: string;
  lines: string[];
  linkLabel: string;
}

function copy(kind: OrderEmailKind, locale: Locale, input: OrderEmailInput): Copy {
  const ref = input.reference;
  if (kind === 'pickup-24' || kind === 'pickup-44') {
    const sv = locale === 'sv';
    const deadline = input.pickupDeadline?.toLocaleString(sv ? 'sv-SE' : 'en-GB', {
      timeZone: 'Europe/Stockholm', dateStyle: 'medium', timeStyle: 'short',
    });
    const final = kind === 'pickup-44';
    return sv ? {
      subject: `${final ? 'Sista påminnelsen' : 'Påminnelse'} om hämtning av ${ref}`,
      lines: [`Din beställning ${ref} väntar i ett skåp.`, deadline ? `Hämta den senast ${deadline} (svensk tid).` : 'Se hämtningstiden i din beställning.'],
      linkLabel: 'Se din beställning',
    } : {
      subject: `${final ? 'Final reminder' : 'Reminder'} to collect ${ref}`,
      lines: [`Order ${ref} is waiting in a locker.`, deadline ? `Collect it by ${deadline} (Swedish time).` : 'Check your order for the pickup deadline.'],
      linkLabel: 'View your order',
    };
  }
  const amount = input.amount ? formatMoney(locale, input.amount) : null;
  if (locale === 'sv') {
    switch (kind) {
      case 'paid':
        return {
          subject: `Din beställning ${ref} är betald`,
          lines: [`Tack! Vi har tagit emot din betalning${amount ? ` på ${amount}` : ''} för beställning ${ref}.`, 'Vi mejlar dig igen när den är redo eller på väg.'],
          linkLabel: 'Se din beställning',
        };
      case 'ready':
        return {
          subject: `Din beställning ${ref} är redo att hämta`,
          lines: [`Din beställning ${ref} är utskriven och redo att hämta.`, 'Öppna beställningen för att se var och hur du hämtar den.'],
          linkLabel: 'Se hämtningsdetaljer',
        };
      case 'out-for-delivery':
        return {
          subject: `Din beställning ${ref} är på väg`,
          lines: [`Din beställning ${ref} har lämnat stationen och är på väg till dig.`],
          linkLabel: 'Följ din beställning',
        };
      case 'refunded':
        return {
          subject: `Återbetalning för beställning ${ref}`,
          lines: [
            input.fullRefund
              ? `Vi har återbetalat hela beloppet${amount ? ` (${amount})` : ''} för beställning ${ref} till ditt ursprungliga betalningssätt.`
              : `Vi har återbetalat ${amount ?? 'en del av beloppet'} för beställning ${ref} till ditt ursprungliga betalningssätt.`,
            'Det kan ta några bankdagar innan pengarna syns på ditt konto.',
          ],
          linkLabel: 'Se din beställning',
        };
    }
  }
  switch (kind) {
    case 'paid':
      return {
        subject: `Your order ${ref} is paid`,
        lines: [`Thank you! We received your payment${amount ? ` of ${amount}` : ''} for order ${ref}.`, 'We will email you again when it is ready or on its way.'],
        linkLabel: 'View your order',
      };
    case 'ready':
      return {
        subject: `Your order ${ref} is ready for pickup`,
        lines: [`Your order ${ref} is printed and ready for pickup.`, 'Open your order to see where and how to collect it.'],
        linkLabel: 'View pickup details',
      };
    case 'out-for-delivery':
      return {
        subject: `Your order ${ref} is out for delivery`,
        lines: [`Your order ${ref} has left the station and is on its way to you.`],
        linkLabel: 'Track your order',
      };
    case 'refunded':
      return {
        subject: `Refund for order ${ref}`,
        lines: [
          input.fullRefund
            ? `We refunded the full amount${amount ? ` (${amount})` : ''} for order ${ref} to your original payment method.`
            : `We refunded ${amount ?? 'part of the amount'} for order ${ref} to your original payment method.`,
          'It can take a few banking days for the money to appear in your account.',
        ],
        linkLabel: 'View your order',
      };
  }
}

/** One order email in the customer's language, as plain text plus a minimal HTML version of the same words. */
export function orderEmail(kind: OrderEmailKind, locale: Locale, input: OrderEmailInput): { subject: string; text: string; html: string } {
  const c = copy(kind, locale, input);
  const text = [...c.lines, '', `${c.linkLabel}: ${input.orderUrl}`].join('\n');
  const html = [
    ...c.lines.map((l) => `<p>${escapeHtml(l)}</p>`),
    `<p><a href="${escapeHtml(input.orderUrl)}">${escapeHtml(c.linkLabel)}</a></p>`,
  ].join('\n');
  return { subject: c.subject, text, html };
}

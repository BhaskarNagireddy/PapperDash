import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockApi, user } from './mock-api';

// A 1x1 PNG: enough for the picker, preview and quality warning paths.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=',
  'base64',
);
const STATION = { id: 'lund-central-1', name: 'Lund C', address: 'Bangatan 1', city: 'Lund', lockers: true };
const PRICES = {
  id: 'prl_1', market: 'SE', currency: 'SEK', vatRateBp: 2500, maxPages: 50, maxFileMb: 50,
  bwTiers: [{ fromPages: 1, toPages: 50, priceMinor: 1000 }], colourTiers: null, activeFrom: '2026-09-27T00:00:00Z',
};
const photoDoc = (status: string) => ({
  id: 'doc_1', fileName: 'photo.png', contentType: 'image/png', sizeBytes: PNG.length, status,
  pageCount: status === 'ready' ? 1 : null, rejection: null, deleteAfter: null,
  createdAt: '2026-12-20T10:00:00Z',
});

async function photoSetup(page: Page, ordering = false) {
  let polls = 0;
  return mockApi(page, {
    'GET /v1/auth/me': () => ({ status: 200, body: { user: user({ locale: 'en' }) } }),
    'GET /v1/status': () => ({ status: 200, body: { ordering } }),
    'GET /v1/pricing': () => ({ status: 200, body: PRICES }),
    'GET /v1/stations': () => ({ status: 200, body: { stations: [STATION] } }),
    'POST /v1/documents': () => ({
      status: 201,
      body: { document: photoDoc('awaiting_upload'), upload: { url: '/v1/documents/dev-upload', fields: { key: 'source/doc_1' }, expiresAt: '', maxBytes: 52428800 } },
    }),
    'POST /v1/documents/dev-upload': () => ({ status: 204 }),
    'POST /v1/documents/doc_1/complete': () => ({ status: 200, body: photoDoc('processing') }),
    'GET /v1/documents/doc_1': () => ({ status: 200, body: photoDoc(polls++ < 1 ? 'processing' : 'ready') }),
    'POST /v1/orders/photo/quote': (req) => {
      const body = req.postDataJSON() as { photo: Record<string, unknown> };
      return {
        status: 200,
        body: {
          photo: body.photo,
          priceListId: 'prl_1',
          lines: [{ kind: 'printing', description: 'Photo printing', amount: { amountMinor: 4900, currency: 'SEK' } }],
          total: { amountMinor: 4900, currency: 'SEK' },
          vat: { amountMinor: 980, currency: 'SEK' },
        },
      };
    },
  });
}

test.describe('photo prints', () => {
  test('upload, crop controls and the live quote price show; ordering closed means Notify me, not checkout', async ({ page }) => {
    const api = await photoSetup(page, false);
    await page.goto('/en/photos');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Print a photo');
    await page.locator('#photo-file').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByTestId('photo-price-total')).toContainText('49');
    await expect(page.getByLabel('Horizontal position')).toBeVisible();
    await expect(page.getByLabel('Zoom')).toBeVisible();
    await expect(page.getByText(/Low resolution/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Notify me' })).toHaveAttribute('href', '/en/waitlist');
    await expect(page.getByRole('button', { name: 'Order and pay' })).toHaveCount(0);
    const quote = api.sent('POST /v1/orders/photo/quote').at(-1)?.body as { photo: { fulfilment: string; stationId?: string } };
    expect(quote.photo.fulfilment).toBe('locker');
    expect(quote.photo.stationId).toBe(STATION.id);
  });

  test('signed-out visitors see ordering-closed waitlist CTA, not a generic error', async ({ page }) => {
    await mockApi(page);
    await page.goto('/en/photos');
    await expect(page.getByText(/Photo ordering is not open yet/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Notify me' })).toHaveAttribute('href', '/en/waitlist');
  });
});

test.describe('legal drafts', () => {
  for (const [path, heading] of [['privacy', 'Privacy policy'], ['terms', 'Terms of service'], ['refunds', 'Refunds and complaints']] as const) {
    test(`/${path} is clearly marked as a draft pending legal review`, async ({ page }) => {
      await page.goto(`/en/${path}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
      await expect(page.getByText('Draft — pending legal review')).toBeVisible();
      await expect(page.getByText(/has not yet been reviewed by a lawyer/)).toBeVisible();
    });
  }

  test('footer links reach the legal pages in Swedish too, with no axe violations', async ({ page }) => {
    await page.goto('/sv');
    await page.getByRole('contentinfo').getByRole('link', { name: 'Integritet' }).click();
    await expect(page).toHaveURL(/\/sv\/privacy$/);
    await expect(page.getByText('Utkast — juridisk granskning återstår')).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`)).toEqual([]);
  });
});

const adminOrder = (patch: Record<string, unknown>) => ({
  id: 'ord_1', kind: 'document', photo: null, reference: 'PD-AAAA11', customerId: 'usr_1', documentId: 'doc_1',
  settings: { colour: 'bw', duplex: false, copies: 1, paperSize: 'A4' }, pages: 2, fulfilment: 'locker',
  stationId: STATION.id, state: 'Paid', total: { amountMinor: 1600, currency: 'SEK' },
  createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z', ...patch,
});

test.describe('admin console', () => {
  test('staff see orders and can filter by state', async ({ page }) => {
    const orders = [
      adminOrder({}),
      adminOrder({
        id: 'ord_2', kind: 'photo', reference: 'PD-BBBB22', state: 'Ready',
        photo: { size: '13x18', finish: 'matte', quantity: 5, crop: { x: 0, y: 0, width: 1, height: 1 }, fulfilment: 'locker', stationId: STATION.id },
        total: { amountMinor: 4900, currency: 'SEK' },
      }),
    ];
    await mockApi(page, {
      'GET /v1/admin/orders': (req) => {
        const state = new URL(req.url()).searchParams.get('state');
        return { status: 200, body: { orders: state ? orders.filter((o) => o.state === state) : orders } };
      },
    });
    await page.goto('/en/admin');
    await expect(page.getByText('PD-AAAA11')).toBeVisible();
    await expect(page.getByText(/Photo · 13 × 18 · Matte × 5/)).toBeVisible();
    await page.getByLabel('Filter by state').selectOption('Ready');
    await expect(page.getByText('PD-BBBB22')).toBeVisible();
    await expect(page.getByText('PD-AAAA11')).toHaveCount(0);
  });

  test('401 asks for staff sign-in and 403 explains staff-only access', async ({ page }) => {
    await mockApi(page, { 'GET /v1/admin/orders': () => ({ status: 401, body: { error: 'not_signed_in', message: 'x' } }) });
    await page.goto('/en/admin');
    await expect(page.getByRole('heading', { name: 'Sign in required' })).toBeVisible();
    await expect(page.locator('#main').getByRole('link', { name: 'Log in' })).toHaveAttribute('href', '/en/login?next=/en/admin');
  });

  test('a customer account gets the staff-only message, no order data', async ({ page }) => {
    await mockApi(page, { 'GET /v1/admin/orders': () => ({ status: 403, body: { error: 'forbidden', message: 'x' } }) });
    await page.goto('/en/admin');
    await expect(page.getByRole('heading', { name: 'Staff access only' })).toBeVisible();
  });
});

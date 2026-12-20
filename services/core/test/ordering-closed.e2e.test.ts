import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PAYMENT_PROVIDER } from '../src/blocks/payments/index.js';
import { APP_CONFIG, type AppConfig } from '../src/platform/config.js';
import { FakePaymentProvider } from './fake-payments.js';
import { png } from './fixtures.js';
import { readyDocument, signUp, startHarness, STATION, upload, type Harness } from './harness.js';

let h: Harness;
let stripe: FakePaymentProvider;
beforeAll(async () => {
  stripe = new FakePaymentProvider();
  h = await startHarness({ overrides: [[PAYMENT_PROVIDER, stripe]] });
});
afterAll(() => h.close());

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('ORDERING_ENABLED=false', () => {
  it('rejects document and photo order creation and payment checkout, while quotes still work', async () => {
    const { token } = await signUp(h, 'closed@example.se');
    const doc = await readyDocument(h, token, 2);
    const img = await upload(h, token, png(1000, 1000), 'photo.png', 'image/png');
    expect(img.status).toBe('ready');
    const photoBody = {
      documentId: img.id,
      photo: { size: '10x15', finish: 'glossy', quantity: 1, crop: { x: 0, y: 0, width: 1, height: 1 }, fulfilment: 'locker', stationId: STATION.id },
    };
    // Orders placed while ordering was open (e.g. just before it closed for a station problem).
    const { body: docOrder } = await h.http().post('/v1/orders').set(auth(token)).send({ documentId: doc, fulfilment: 'delivery', settings: {} }).expect(201);
    const { body: photoOrder } = await h.http().post('/v1/orders/photo').set(auth(token)).send(photoBody).expect(201);

    const config = h.app.get(APP_CONFIG) as AppConfig;
    config.orderingEnabled = false;
    try {
      expect((await h.http().get('/v1/status').expect(200)).body).toEqual({ ordering: false });

      const createDoc = await h.http().post('/v1/orders').set(auth(token)).send({ documentId: doc, fulfilment: 'delivery', settings: {} }).expect(503);
      expect(createDoc.body.error).toBe('ordering_closed');
      const createPhoto = await h.http().post('/v1/orders/photo').set(auth(token)).send(photoBody).expect(503);
      expect(createPhoto.body.error).toBe('ordering_closed');

      const sessionsBefore = stripe.sessions.size;
      const checkoutDoc = await h.http().post(`/v1/orders/${docOrder.id}/checkout`).set(auth(token)).expect(503);
      expect(checkoutDoc.body.error).toBe('ordering_closed');
      const checkoutPhoto = await h.http().post(`/v1/orders/${photoOrder.id}/checkout`).set(auth(token)).expect(503);
      expect(checkoutPhoto.body.error).toBe('ordering_closed');
      // No checkout session was created at the provider for either order.
      expect(stripe.sessions.size).toBe(sessionsBefore);

      // Quotes stay available while closed, so customers can still see prices (existing behaviour).
      await h.http().post('/v1/orders/quote').set(auth(token)).send({ documentId: doc, fulfilment: 'delivery', settings: {} }).expect(200);
      await h.http().post('/v1/orders/photo/quote').set(auth(token)).send(photoBody).expect(200);
    } finally {
      config.orderingEnabled = true;
    }
    // Reopening lets the same orders check out again.
    await h.http().post(`/v1/orders/${docOrder.id}/checkout`).set(auth(token)).expect(200);
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { IdentityService } from '../src/blocks/identity/identity.service.js';
import { png } from './fixtures.js';
import { readyDocument, signUp, startHarness, STATION, upload, type Harness } from './harness.js';

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(() => h.close());

const photo = (documentId: string, extra: Record<string, unknown> = {}) => ({
  documentId,
  photo: { size: '10x15', finish: 'glossy', quantity: 5, crop: { x: 0, y: 0, width: 1, height: 1 }, fulfilment: 'locker', stationId: STATION.id, ...extra },
});

describe('photo orders', () => {
  it('persists a photo order priced from the pack price list', async () => {
    const { token } = await signUp(h, 'photo@example.se');
    const img = await upload(h, token, png(3000, 2000), 'family.png', 'image/png');
    expect(img.status).toBe('ready');
    const quote = await h.http().post('/v1/orders/photo/quote').set('Authorization', `Bearer ${token}`).send(photo(img.id)).expect(200);
    // 5-pack = 49 kr, locker pickup, no delivery fee.
    expect(quote.body.total).toEqual({ amountMinor: 4900, currency: 'SEK' });
    const res = await h.http().post('/v1/orders/photo').set('Authorization', `Bearer ${token}`).send(photo(img.id)).expect(201);
    expect(res.body).toMatchObject({ kind: 'photo', state: 'Draft', total: { amountMinor: 4900 }, photo: { size: '10x15', quantity: 5 } });
    const got = await h.http().get(`/v1/orders/${res.body.id}`).set('Authorization', `Bearer ${token}`).expect(200);
    expect(got.body.kind).toBe('photo');
  });

  it('adds the configured delivery fee and cheapest pack mix', async () => {
    const { token } = await signUp(h, 'photo-delivery@example.se');
    const img = await upload(h, token, png(3000, 2000), 'trip.png', 'image/png');
    // 12 x 13x18: 10-pack 79 + 2 singles 58 = 137 kr, + 39 delivery = 176 kr.
    const quote = await h.http().post('/v1/orders/photo/quote').set('Authorization', `Bearer ${token}`)
      .send(photo(img.id, { size: '13x18', quantity: 12, fulfilment: 'delivery', stationId: undefined })).expect(200);
    expect(quote.body.total.amountMinor).toBe(17600);
    expect(quote.body.lines.map((l: { kind: string }) => l.kind)).toEqual(['printing', 'delivery']);
  });

  it('rejects non-image documents and other customers images', async () => {
    const { token } = await signUp(h, 'photo-pdf@example.se');
    const { token: other } = await signUp(h, 'photo-other@example.se');
    const pdf = await readyDocument(h, token);
    await h.http().post('/v1/orders/photo').set('Authorization', `Bearer ${token}`).send(photo(pdf)).expect(400);
    const img = await upload(h, other, png(1000, 1000), 'theirs.png', 'image/png');
    await h.http().post('/v1/orders/photo').set('Authorization', `Bearer ${token}`).send(photo(img.id)).expect(404);
  });

  it('admin can change photo pricing by publishing a price list; staff list is role-gated', async () => {
    const { token, user } = await signUp(h, 'photo-admin@example.se');
    await h.http().get('/v1/admin/orders').set('Authorization', `Bearer ${token}`).expect(403);
    await h.app.get(IdentityService).setRoles(user.id, ['admin']);
    const current = await h.http().get('/v1/pricing').expect(200);
    expect(current.body.photo).toMatchObject({ deliveryMinor: 3900, packs: [{ quantity: 5, priceMinor: 4900 }, { quantity: 10, priceMinor: 7900 }, { quantity: 20, priceMinor: 12900 }] });
    const input = { currency: current.body.currency, vatRateBp: current.body.vatRateBp, maxPages: current.body.maxPages, maxFileMb: current.body.maxFileMb, bwTiers: current.body.bwTiers, colourTiers: current.body.colourTiers, photo: current.body.photo };
    input.photo = { ...input.photo, deliveryMinor: 5900 };
    await h.http().put('/v1/admin/pricing/SE').set('Authorization', `Bearer ${token}`).send(input).expect(200);
    const img = await upload(h, token, png(2000, 2000), 'admin.png', 'image/png');
    const quote = await h.http().post('/v1/orders/photo/quote').set('Authorization', `Bearer ${token}`)
      .send(photo(img.id, { quantity: 1, fulfilment: 'delivery', stationId: undefined })).expect(200);
    expect(quote.body.total.amountMinor).toBe(1900 + 5900);
    const list = await h.http().get('/v1/admin/orders?state=Draft').set('Authorization', `Bearer ${token}`).expect(200);
    expect(list.body.orders.length).toBeGreaterThan(0);
    expect(list.body.orders.every((o: { state: string }) => o.state === 'Draft')).toBe(true);
  });
});

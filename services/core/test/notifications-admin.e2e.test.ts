import type { PaymentProviderEvent } from '@papperdash/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { IdentityService } from '../src/blocks/identity/index.js';
import { PAYMENT_PROVIDER } from '../src/blocks/payments/index.js';
import { FakePaymentProvider } from './fake-payments.js';
import { lastToken, readyDocument, signUp, startHarness, STATION, type Harness } from './harness.js';

let h: Harness;
let stripe: FakePaymentProvider;
let supportToken: string;
beforeAll(async () => {
  stripe = new FakePaymentProvider();
  h = await startHarness({ overrides: [[PAYMENT_PROVIDER, stripe]] });
  const support = await signUp(h, 'support@papperdash.se');
  await h.app.get(IdentityService).setRoles(support.user.id, ['support']);
  supportToken = support.token;
});
afterAll(() => h.close());

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const webhook = (event: PaymentProviderEvent) =>
  h.http().post('/v1/payments/webhooks/stripe').set('stripe-signature', 'fake-valid-signature').set('content-type', 'application/json').send(JSON.stringify(event));
const emailsTo = (to: string) => h.email.sent.filter((m) => m.to === to);

/** Registers in Swedish (signUp uses English), verifies and logs in. */
async function signUpSv(email: string) {
  const password = 'correct horse battery';
  await h.http().post('/v1/auth/register').send({ email, password, locale: 'sv' }).expect(201);
  await h.http().post('/v1/auth/verify-email').send({ token: lastToken(h.email, email) }).expect(204);
  const res = await h.http().post('/v1/auth/login').send({ email, password }).expect(200);
  return { token: res.body.token as string, user: res.body.user as { id: string } };
}

async function paidOrder(email: string, fulfilment: 'delivery' | 'locker' = 'delivery', sv = false) {
  const { token } = sv ? await signUpSv(email) : await signUp(h, email);
  const documentId = await readyDocument(h, token, 3);
  const body = { documentId, fulfilment, settings: { copies: 2 }, ...(fulfilment === 'locker' ? { stationId: STATION.id } : {}) };
  const { body: order } = await h.http().post('/v1/orders').set(auth(token)).send(body).expect(201);
  await h.http().post(`/v1/orders/${order.id}/checkout`).set(auth(token)).expect(200);
  await webhook(stripe.pay(stripe.latest().id)).expect(200);
  await h.flush();
  return { token, order };
}

const staffTransition = (id: string, to: string, reason = 'Handled by support') =>
  h.http().post(`/v1/admin/orders/${id}/transition`).set(auth(supportToken)).send({ to, reason });

describe('order notification emails', () => {
  it('emails paid (en), then out-for-delivery, exactly once each, without file details', async () => {
    const { order } = await paidOrder('notify-en@example.se');
    let sent = emailsTo('notify-en@example.se').filter((m) => m.subject.includes(order.reference));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toMatch(/is paid/);
    expect(sent[0]!.text).toContain('16.00');
    expect(sent[0]!.text).not.toContain('notes.pdf');
    expect(sent[0]!.html).toContain(`/en/orders/${order.id}`);

    for (const to of ['Queued', 'Printing', 'Printed', 'ReadyForCourier', 'OutForDelivery']) {
      await staffTransition(order.id, to).expect(200);
    }
    await h.flush();
    await h.flush(); // redelivery must not resend
    sent = emailsTo('notify-en@example.se').filter((m) => m.subject.includes(order.reference));
    expect(sent.map((m) => m.subject)).toEqual([
      expect.stringMatching(/is paid/),
      expect.stringMatching(/out for delivery/),
    ]);
  });

  it('emails ready-for-pickup in Swedish for a locker order', async () => {
    const { order } = await paidOrder('notify-sv@example.se', 'locker', true);
    for (const to of ['Queued', 'Printing', 'Printed', 'Ready']) await staffTransition(order.id, to).expect(200);
    await h.flush();
    const sent = emailsTo('notify-sv@example.se').filter((m) => m.subject.includes(order.reference));
    expect(sent.map((m) => m.subject)).toEqual([expect.stringMatching(/är betald/), expect.stringMatching(/redo att hämta/)]);
    expect(sent[1]!.html).toContain(`/sv/orders/${order.id}`);
  });

  it('emails a partial refund once, and a full refund once (not again for the Refunded state)', async () => {
    const { order } = await paidOrder('notify-refund@example.se');
    await h.http().post(`/v1/admin/orders/${order.id}/refunds`).set(auth(supportToken)).send({ amountMinor: 600, reason: 'One page printed badly' }).expect(201);
    await h.flush();
    let refunds = emailsTo('notify-refund@example.se').filter((m) => /Refund/.test(m.subject));
    expect(refunds).toHaveLength(1);
    expect(refunds[0]!.text).toContain('6.00');
    expect(refunds[0]!.text).not.toMatch(/full amount/);

    await h.http().post(`/v1/admin/orders/${order.id}/refunds`).set(auth(supportToken)).send({ reason: 'Customer cancelled' }).expect(201);
    await h.flush();
    await h.flush();
    refunds = emailsTo('notify-refund@example.se').filter((m) => /Refund/.test(m.subject));
    expect(refunds).toHaveLength(2);
    expect(refunds[1]!.text).toContain('10.00'); // remaining 1600 - 600
  });
});

describe('admin console order APIs', () => {
  it('gives staff detail with audit history and refuses customers', async () => {
    const { token, order } = await paidOrder('admin-detail@example.se');
    await h.http().get(`/v1/admin/orders/${order.id}`).set(auth(token)).expect(403);
    await h.http().get(`/v1/admin/orders/${order.id}`).expect(401);
    const res = await h.http().get(`/v1/admin/orders/${order.id}`).set(auth(supportToken)).expect(200);
    expect(res.body.order).toMatchObject({ id: order.id, state: 'Paid', reference: order.reference });
    expect(res.body.history.map((x: { to: string }) => x.to)).toEqual(['AwaitingPayment', 'Paid']);
    expect(res.body.history[1].actor).toEqual({ kind: 'system', block: 'payments' });
    await h.http().get('/v1/admin/orders/ord_missing').set(auth(supportToken)).expect(404);
  });

  it('lets staff transition with an audited reason, through the state machine only', async () => {
    const { token, order } = await paidOrder('admin-transition@example.se');
    await h.http().post(`/v1/admin/orders/${order.id}/transition`).set(auth(token)).send({ to: 'Queued', reason: 'please' }).expect(403);
    // A reason is required for the audit trail.
    await h.http().post(`/v1/admin/orders/${order.id}/transition`).set(auth(supportToken)).send({ to: 'Queued' }).expect(400);
    // Skipping states is refused by the state machine.
    const skip = await staffTransition(order.id, 'Printed').expect(409);
    expect(skip.body.error).toBe('invalid_transition');

    const res = await staffTransition(order.id, 'Queued', 'Station jam cleared, re-queued').expect(200);
    expect(res.body.state).toBe('Queued');
    const detail = await h.http().get(`/v1/admin/orders/${order.id}`).set(auth(supportToken)).expect(200);
    const last = detail.body.history.at(-1);
    expect(last).toMatchObject({ from: 'Paid', to: 'Queued', reason: 'Station jam cleared, re-queued' });
    expect(last.actor.kind).toBe('staff');
  });

  it('refuses staff faking money states: Paid and Refunded come from payments/refunds only', async () => {
    const { token } = await signUp(h, 'admin-money@example.se');
    const documentId = await readyDocument(h, token, 1);
    const { body: order } = await h.http().post('/v1/orders').set(auth(token)).send({ documentId, fulfilment: 'delivery', settings: {} }).expect(201);
    await h.http().post(`/v1/orders/${order.id}/checkout`).set(auth(token)).expect(200); // AwaitingPayment, unpaid
    const paid = await staffTransition(order.id, 'Paid', 'Customer says they paid').expect(422);
    expect(paid.body.error).toBe('staff_transition_forbidden');

    await webhook(stripe.pay(stripe.latest().id)).expect(200);
    await h.flush();
    const refunded = await staffTransition(order.id, 'Refunded', 'Just mark it refunded').expect(422);
    expect(refunded.body.error).toBe('staff_transition_forbidden');
    // The real refund path still works and is the one that moves the order.
    await h.http().post(`/v1/admin/orders/${order.id}/refunds`).set(auth(supportToken)).send({ reason: 'Full refund' }).expect(201);
    await h.flush();
    const detail = await h.http().get(`/v1/admin/orders/${order.id}`).set(auth(supportToken)).expect(200);
    expect(detail.body.order.state).toBe('Refunded');
  });
});

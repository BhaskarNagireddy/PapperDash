import { test, expect } from '@playwright/test';
import { pickupServer } from '../station/pickup.mjs';

for (const offline of [false, true]) {
  test('station pickup ' + (offline ? 'offline' : 'collection'), async ({ page }) => {
    const calls = [];
    const server = pickupServer({ station: 'lund', key: 'synthetic-key', session: 'synthetic-session', order: 'demo' }, async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return Response.json({ lockerId: 'L-03', nonce: 'private-cycle' }, { status: offline ? 503 : 200 });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const root = 'http://127.0.0.1:' + server.address().port;
      await page.goto(root);
      expect((await page.request.post(root + '/open')).status()).toBe(403);
      expect(calls).toHaveLength(0);
      await page.getByText('Öppna mitt skåp').click();
      if (offline) {
        await expect(page.getByRole('heading')).toHaveText('Kontrollera din order');
        expect(calls).toHaveLength(1);
        return;
      }
      await expect(page.getByRole('heading')).toHaveText('Skåp L-03');
      expect(await page.content()).not.toMatch(/synthetic-key|synthetic-session|private-cycle/);
      await page.getByText('English').click();
      await page.getByText('Simulate door closure').click();
      await expect(page.getByRole('heading')).toHaveText('All done');
      expect(calls.map(c => c.url.split('/').pop())).toEqual(['open', 'close']);
      expect(calls[1].body.nonce).toBe('private-cycle');
      expect((await page.request.get(root)).status()).toBe(410);
    } finally {
      server.close();
    }
  });
}

test('station waits for approval and keeps the claimed session out of browser responses', async ({ page }) => {
  const calls = [];
  let approved = false;
  const token = 'a'.repeat(43);
  const server = pickupServer({ station: 'lund', key: 'synthetic-key', order: 'demo' }, async (url, init) => {
    calls.push(url);
    if (url.endsWith('/challenges')) return Response.json({ id: 'qa', qrUrl: 'http://localhost:3000/qr#/' + token });
    if (url.endsWith('/qa')) return Response.json(approved ? { token: 'private-station-session' } : { status: 'pending' });
    if (init.headers.authorization !== 'Bearer private-station-session') return Response.json({}, { status: 401 });
    return Response.json({ lockerId: 'L-05', nonce: 'private-door' });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const replies = [];
    await page.route('**/claim', async route => {
      const response = await route.fetch();
      replies.push(await response.text());
      await route.fulfill({ response });
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.getByText('English').click();
    await page.getByText('Start', { exact: true }).click();
    await expect(page.getByRole('link')).toHaveAttribute('href', 'http://localhost:3000/qr#/' + token);
    await page.getByText('Check status').click();
    await expect.poll(() => replies.length).toBe(1);
    await expect(page.getByText('Open my locker')).toHaveCount(0);
    approved = true;
    await page.getByText('Check status').click();
    await page.getByText('Open my locker').click();
    expect(await page.content()).not.toContain(token);
    expect(replies.join('')).not.toContain('private-station-session');
    await page.getByText('Simulate door closure').click();
    await expect(page.getByRole('heading')).toHaveText('All done');
    expect(calls.map(url => url.split('/').pop())).toEqual(['challenges', 'qa', 'qa', 'open', 'close']);
  } finally {
    server.close();
  }
});

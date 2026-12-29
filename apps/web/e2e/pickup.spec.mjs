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

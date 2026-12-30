import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

// One local sandbox session per process. Never serve on a public interface.
export function pickupServer({ station, key, session, order }, request = fetch) {
  if (!station || !key || !/^[a-zA-Z0-9_-]+$/.test(order ?? '')) throw new Error('Missing simulator credentials or order');
  const page = readFileSync(new URL('./pickup.html', import.meta.url), 'utf8');
  const csrf = randomUUID();
  let challenge;
  let nonce;
  let busy = false;
  let done = false;
  const deadline = Date.now() + 120000;
  return createServer(async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'nonce-" + csrf + "'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'");
    const send = (status, data = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (req.headers.host !== host) return send(403);
    if (done || Date.now() >= deadline) return send(410);
    if (req.method === 'GET' && req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(page.replaceAll('SESSION_NONCE', csrf).replace('INITIAL_STATE', session ? 'ready' : 'start'));
    }
    if (req.method !== 'POST' || req.headers.origin !== 'http://' + host || req.headers['x-cycle'] !== csrf) return send(403);
    if (busy || req.url !== (!session ? (challenge ? '/claim' : '/challenge') : nonce ? '/close' : '/open')) return send(409);
    busy = true;
    try {
      if (!session) {
        const path = 'http://127.0.0.1:4000/v1/auth/qr/challenges';
        const response = await request(challenge ? path + '/' + encodeURIComponent(challenge) : path, {
          method: challenge ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
          headers: { 'x-station-id': station, 'x-station-key': key },
        });
        if (!response.ok) return send(409);
        const data = await response.json();
        if (!challenge) {
          // Local test browser only. Normalize the old and fragment QR formats.
          const token = data.qrUrl?.split('/').pop();
          if (!data.id || !/^[A-Za-z0-9_-]{40,128}$/.test(token ?? '')) return send(502);
          challenge = data.id;
          return send(200, { approval: 'http://localhost:3000/qr#/' + token });
        }
        if (data.status === 'pending') return send(200, { pending: true });
        if (!data.token) return send(410);
        session = data.token;
        challenge = undefined;
        return send(200, { approved: true });
      }
      const result = await request('http://127.0.0.1:4000/v1/orders/' + order + '/simulator' + req.url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { 'content-type': 'application/json', 'x-station-id': station, 'x-station-key': key, authorization: 'Bearer ' + session },
        body: JSON.stringify({ nonce }),
      });
      if (!result.ok) return send(409);
      const data = await result.json();
      if (!/^L-\d{2}$/.test(data.lockerId)) return send(502);
      if (nonce) {
        done = true;
        nonce = undefined;
        return send(200, { collected: true });
      }
      if (!data.nonce) return send(502);
      nonce = data.nonce;
      send(200, { lockerId: data.lockerId });
    } catch {
      send(502);
    } finally {
      busy = false;
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { SIM_STATION: station, SIM_KEY: key, SIM_SESSION: session, SIM_ORDER: order } = process.env;
  const server = pickupServer({ station, key, session, order });
  server.listen(4188, '127.0.0.1');
  setTimeout(() => server.close(), 120000);
}

import { createServer, type Server } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { ClamAvScanner, PassThroughScanner } from './scanner.js';

let server: Server | undefined;
afterEach(() => server?.close());

/** A fake clamd that reads one INSTREAM upload and replies with `reply`. Returns the port and received bytes. */
async function fakeClamd(reply: string): Promise<{ port: number; received: () => Buffer }> {
  const chunks: Buffer[] = [];
  server = createServer((socket) => {
    let replied = false;
    socket.on('error', () => undefined);
    socket.on('data', (c: Buffer) => {
      chunks.push(c);
      // INSTREAM ends with a zero-length chunk, not a half-close; reply once it arrives.
      const all = Buffer.concat(chunks);
      if (!replied && all.length >= 4 && all.subarray(all.length - 4).equals(Buffer.alloc(4))) {
        replied = true;
        socket.end(reply);
      }
    });
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const address = server.address() as { port: number };
  return { port: address.port, received: () => Buffer.concat(chunks) };
}

describe('ClamAvScanner', () => {
  it('streams the file with INSTREAM and reports clean on OK', async () => {
    const { port, received } = await fakeClamd('stream: OK\0');
    const scanner = new ClamAvScanner('127.0.0.1', port, 2000);
    await expect(scanner.scan(Buffer.from('hello file'))).resolves.toBe('clean');
    const sent = received();
    expect(sent.subarray(0, 10).toString('latin1')).toBe('zINSTREAM\0');
    expect(sent.includes(Buffer.from('hello file'))).toBe(true);
  });

  it('reports infected on FOUND', async () => {
    const { port } = await fakeClamd('stream: Eicar-Signature FOUND\0');
    await expect(new ClamAvScanner('127.0.0.1', port, 2000).scan(Buffer.from('x'))).resolves.toBe('infected');
  });

  it('fails closed (unavailable, never clean) on errors, garbage replies and unreachable hosts', async () => {
    const { port } = await fakeClamd('stream: something went wrong ERROR\0');
    await expect(new ClamAvScanner('127.0.0.1', port, 2000).scan(Buffer.from('x'))).resolves.toBe('unavailable');
    // Nothing listens on port 1.
    await expect(new ClamAvScanner('127.0.0.1', 1, 2000).scan(Buffer.from('x'))).resolves.toBe('unavailable');
  });
});

describe('PassThroughScanner', () => {
  it('is the explicit development/test scanner and reports clean', async () => {
    await expect(new PassThroughScanner().scan(Buffer.from('anything'))).resolves.toBe('clean');
  });
});

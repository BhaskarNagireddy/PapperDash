import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MalwareScanner, type ScanResult } from '../src/blocks/documents/index.js';
import { pdfWithPages, png } from './fixtures.js';
import { signUp, startHarness, upload, type Harness } from './harness.js';

/** Scanner stub whose verdict the test controls, standing in for clamd. */
class StubScanner extends MalwareScanner {
  verdict: ScanResult = 'clean';
  async scan(): Promise<ScanResult> {
    return this.verdict;
  }
}

let h: Harness;
let scanner: StubScanner;
beforeAll(async () => {
  scanner = new StubScanner();
  h = await startHarness({ overrides: [[MalwareScanner, scanner]] });
});
afterAll(() => h.close());

/** Inserts a PNG tEXt chunk (with a correct CRC) just before IEND. */
function pngWithText(text: string): Buffer {
  const base = png(100, 100);
  const data = Buffer.from(`Comment\0${text}`, 'latin1');
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write('tEXt', 4, 'latin1');
  data.copy(chunk, 8);
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  let crc = 0xffffffff;
  for (const b of chunk.subarray(4, 8 + data.length)) crc = crcTable[(crc ^ b) & 0xff]! ^ (crc >>> 8);
  chunk.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 8 + data.length);
  return Buffer.concat([base.subarray(0, base.length - 12), chunk, base.subarray(base.length - 12)]);
}

describe('document security hooks', () => {
  it('strips image metadata from the printable copy', async () => {
    scanner.verdict = 'clean';
    const { token } = await signUp(h, 'exif@example.se');
    const doc = await upload(h, token, pngWithText('GPS 59.3293 GPSDATA'), 'holiday.png', 'image/png');
    expect(doc.status).toBe('ready');
    const printKeys = [...h.storage.objects.keys()].filter((k) => k.startsWith('print/'));
    expect(printKeys.length).toBeGreaterThan(0);
    for (const key of printKeys) {
      expect(h.storage.objects.get(key)!.body.includes(Buffer.from('GPSDATA'))).toBe(false);
    }
  });

  it('rejects a file the scanner flags as infected', async () => {
    scanner.verdict = 'infected';
    const { token } = await signUp(h, 'malware@example.se');
    const doc = await upload(h, token, await pdfWithPages(1));
    expect(doc.status).toBe('rejected');
    expect(doc.rejection?.reason).toBe('malware');
    scanner.verdict = 'clean';
  });

  it('fails closed while the scanner is unavailable, then processes on retry', async () => {
    scanner.verdict = 'unavailable';
    const { token } = await signUp(h, 'scanner-down@example.se');
    const doc = await upload(h, token, await pdfWithPages(2));
    // Not ready, not rejected: still processing, waiting for the scanner. Never accepted unscanned.
    expect(doc.status).toBe('processing');
    scanner.verdict = 'clean';
    await h.flush();
    const after = await h.http().get(`/v1/documents/${doc.id}`).set('Authorization', `Bearer ${token}`).expect(200);
    expect(after.body.status).toBe('ready');
    expect(after.body.pageCount).toBe(2);
  });
});

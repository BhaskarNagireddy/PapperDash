import { describe, expect, it } from 'vitest';
import { PhotoPrintInput, photoQuality, quotePhotoPrint } from './photos.js';

describe('printed photo copies', () => {
  it('accepts size, finish, crop and locker fulfilment', () => {
    const input = PhotoPrintInput.parse({
      size: '10x15',
      finish: 'matte',
      quantity: 5,
      crop: { x: 0.1, y: 0, width: 0.8, height: 1 },
      fulfilment: 'locker',
      stationId: 'lund-central-1',
    });
    expect(quotePhotoPrint(input)).toEqual({ amountMinor: 9500, currency: 'SEK' });
    expect(quotePhotoPrint({ ...input, fulfilment: 'delivery' }).amountMinor).toBe(13400);
  });

  it('rejects a crop outside the image', () => {
    expect(() =>
      PhotoPrintInput.parse({ size: '13x18', crop: { x: 0.5, y: 0, width: 0.6, height: 1 }, fulfilment: 'locker' }),
    ).toThrow();
  });

  it('warns on low resolution instead of silently cropping', () => {
    expect(photoQuality(3000, 2000, { x: 0, y: 0, width: 1, height: 1 }, '10x15').warning).toBeNull();
    expect(photoQuality(600, 400, { x: 0, y: 0, width: 1, height: 1 }, '13x18').warning).toBe('low_resolution');
  });
});

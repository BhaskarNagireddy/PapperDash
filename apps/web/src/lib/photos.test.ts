import { describe, expect, it } from 'vitest';
import { cropFromPosition, fallbackPhotoTotal, isQuoteUnavailable, photoOrderInput, photoPrintQuality, type PhotoChoices } from './photos';

const base: PhotoChoices = {
  size: '10x15',
  finish: 'matte',
  quantity: 5,
  positionX: 0.5,
  positionY: 0.5,
  zoom: 1,
  fulfilment: 'locker',
  stationId: 'lund-1',
};

describe('cropFromPosition', () => {
  it('keeps the print aspect ratio and stays inside the image at the extremes', () => {
    for (const [w, h] of [[4000, 3000], [3000, 4000], [2000, 2000]] as const) {
      for (const size of ['10x15', '13x18', '15x15'] as const) {
        const crop = cropFromPosition(w, h, size, 1, 0, 2.5);
        expect(crop.x).toBeGreaterThanOrEqual(0);
        expect(crop.y).toBeGreaterThanOrEqual(0);
        expect(crop.x + crop.width).toBeLessThanOrEqual(1.000001);
        expect(crop.y + crop.height).toBeLessThanOrEqual(1.000001);
        const [cw, ch] = size.split('x').map(Number) as [number, number];
        expect((crop.width * w) / (crop.height * h)).toBeCloseTo(cw / ch, 6);
      }
    }
  });

  it('centres by default and zooms by shrinking the crop', () => {
    const full = cropFromPosition(3000, 2000, '15x15', 0.5, 0.5, 1);
    expect(full.x).toBeCloseTo(1 / 6);
    expect(full.y).toBe(0);
    expect(full.width).toBeCloseTo(2 / 3);
    expect(full.height).toBe(1);
    const zoomed = cropFromPosition(3000, 2000, '15x15', 0.5, 0.5, 2);
    expect(zoomed.width).toBeCloseTo(full.width / 2);
    expect(zoomed.x + zoomed.width / 2).toBeCloseTo(0.5);
  });
});

describe('photoOrderInput', () => {
  const crop = { x: 0, y: 0, width: 0.5, height: 0.75 };

  it('sends a station for locker orders and none for delivery', () => {
    expect(photoOrderInput('doc_1', crop, base)).toEqual({
      documentId: 'doc_1',
      photo: { size: '10x15', finish: 'matte', quantity: 5, crop, fulfilment: 'locker', stationId: 'lund-1' },
    });
    expect(photoOrderInput('doc_1', crop, { ...base, fulfilment: 'delivery', stationId: '' })?.photo).not.toHaveProperty('stationId');
  });

  it('waits for a station before quoting a locker order, and clamps quantity to the contract range', () => {
    expect(photoOrderInput('doc_1', crop, { ...base, stationId: '' })).toBeNull();
    expect(photoOrderInput('doc_1', crop, { ...base, quantity: 999 })?.photo.quantity).toBe(50);
  });
});

describe('quality and fallback pricing', () => {
  it('warns below 150 DPI and not above it', () => {
    const crop = { x: 0, y: 0, width: 1, height: 1 };
    expect(photoPrintQuality(500, 750, crop, '10x15').warning).toBe('low_resolution');
    expect(photoPrintQuality(3000, 4500, crop, '10x15').warning).toBeNull();
  });

  it('fallback uses the earlier agreed single-copy pricing plus delivery, from contracts', () => {
    expect(fallbackPhotoTotal({ size: '10x15', quantity: 1, fulfilment: 'locker' })).toEqual({ amountMinor: 1900, currency: 'SEK' });
    expect(fallbackPhotoTotal({ size: '13x18', quantity: 2, fulfilment: 'delivery' })).toEqual({ amountMinor: 2900 * 2 + 3900, currency: 'SEK' });
  });

  it('only network and server failures count as quote-unavailable', () => {
    expect(isQuoteUnavailable(0)).toBe(true);
    expect(isQuoteUnavailable(503)).toBe(true);
    expect(isQuoteUnavailable(422)).toBe(false);
    expect(isQuoteUnavailable(401)).toBe(false);
  });
});

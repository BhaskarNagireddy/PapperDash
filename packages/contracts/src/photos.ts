import { z } from 'zod';
import { FULFILMENT_METHODS, type Money } from './orders.js';
import type { QuoteLine } from './pricing.js';

/**
 * Printed photo copies (not photo magnets): the customer uploads an image,
 * chooses a print size, crops/previews it, pays, and collects the printed
 * copy from a locker or receives it by delivery.
 * Sizes/prices are draft test-mode values pending Bhaskar's approval.
 */
export const PHOTO_SIZES = [
  { id: '10x15', widthCm: 10, heightCm: 15, priceMinor: 1900 },
  { id: '13x18', widthCm: 13, heightCm: 18, priceMinor: 2900 },
  { id: '15x15', widthCm: 15, heightCm: 15, priceMinor: 2900 },
] as const;
export type PhotoSizeId = (typeof PHOTO_SIZES)[number]['id'];
export const PHOTO_FINISHES = ['glossy', 'matte'] as const;
export type PhotoFinish = (typeof PHOTO_FINISHES)[number];

/** Crop rectangle in normalised image coordinates; must stay inside the image. */
export const PhotoCrop = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().gt(0).max(1),
    height: z.number().gt(0).max(1),
  })
  .refine((c) => c.x + c.width <= 1.000001 && c.y + c.height <= 1.000001, {
    message: 'Crop must stay inside the image',
  });
export type PhotoCrop = z.infer<typeof PhotoCrop>;

export const PhotoPrintInput = z.object({
  size: z.enum(['10x15', '13x18', '15x15']),
  finish: z.enum(PHOTO_FINISHES).default('glossy'),
  quantity: z.int().min(1).max(50).default(1),
  crop: PhotoCrop,
  fulfilment: z.enum(FULFILMENT_METHODS),
  stationId: z.string().min(1).max(64).optional(),
});
export type PhotoPrintInput = z.infer<typeof PhotoPrintInput>;

/** A photo order references an uploaded image document, so storage, retention and deletion are shared with documents. */
export const CreatePhotoOrderInput = z
  .object({
    documentId: z.string().min(1).max(64),
    photo: PhotoPrintInput,
  })
  .refine((o) => o.photo.fulfilment === 'delivery' || !!o.photo.stationId, {
    message: 'Walk-up and locker orders need a station',
    path: ['photo', 'stationId'],
  });
export type CreatePhotoOrderInput = z.infer<typeof CreatePhotoOrderInput>;

export interface PhotoOrderQuoteView {
  photo: PhotoPrintInput;
  priceListId: string;
  lines: QuoteLine[];
  total: Money;
  vat: Money;
}

/** Fallback single-copy total; persisted orders price from the admin-editable price list instead. */
export function quotePhotoPrinting(input: Pick<PhotoPrintInput, 'size' | 'quantity'>): Money {
  return { amountMinor: photoSize(input.size).priceMinor * input.quantity, currency: 'SEK' };
}

export function photoSize(id: PhotoSizeId) {
  return PHOTO_SIZES.find((s) => s.id === id)!;
}

/** Draft test-mode price, VAT included. Delivery fee is quoted by the courier in production. */
export function quotePhotoPrint(input: Pick<PhotoPrintInput, 'size' | 'quantity' | 'fulfilment'>): Money {
  const deliveryMinor = input.fulfilment === 'delivery' ? 3900 : 0;
  return { amountMinor: photoSize(input.size).priceMinor * input.quantity + deliveryMinor, currency: 'SEK' };
}

/** Effective DPI of the cropped region at the chosen print size; below 150 warns, never silently crops. */
export function photoQuality(imageWidthPx: number, imageHeightPx: number, crop: PhotoCrop, size: PhotoSizeId) {
  const s = photoSize(size);
  const dpiX = (imageWidthPx * crop.width) / (s.widthCm / 2.54);
  const dpiY = (imageHeightPx * crop.height) / (s.heightCm / 2.54);
  const dpi = Math.floor(Math.min(dpiX, dpiY));
  return { dpi, warning: dpi < 150 ? ('low_resolution' as const) : null };
}

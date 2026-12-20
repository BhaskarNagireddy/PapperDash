import {
  photoQuality,
  photoSize,
  quotePhotoPrint,
  type CreatePhotoOrderInput,
  type Money,
  type PhotoCrop,
  type PhotoFinish,
  type FulfilmentMethod,
  type PhotoSizeId,
} from '@papperdash/contracts';

/** How a photo print is collected. Walk-up printing is for documents; photos are packed for locker or delivery. */
export type PhotoFulfilment = 'locker' | 'delivery';

export interface PhotoChoices {
  size: PhotoSizeId;
  finish: PhotoFinish;
  quantity: number;
  /** Crop centre position, 0 (left/top) to 1 (right/bottom). */
  positionX: number;
  positionY: number;
  /** 1 = the largest crop of the print's shape that fits the image; higher zooms in. */
  zoom: number;
  fulfilment: PhotoFulfilment;
  stationId: string;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.5));

/**
 * The crop rectangle (normalised image coordinates) for a position/zoom choice.
 * It always has the print size's aspect ratio and always stays inside the image,
 * which is exactly what the backend's PhotoCrop contract requires.
 */
export function cropFromPosition(
  imageWidthPx: number,
  imageHeightPx: number,
  size: PhotoSizeId,
  positionX: number,
  positionY: number,
  zoom: number,
): PhotoCrop {
  const { widthCm, heightCm } = photoSize(size);
  const targetAspect = widthCm / heightCm;
  const imageAspect = imageWidthPx > 0 && imageHeightPx > 0 ? imageWidthPx / imageHeightPx : targetAspect;
  // Largest rectangle of the target aspect that fits, then shrink it by the zoom.
  let width = imageAspect > targetAspect ? targetAspect / imageAspect : 1;
  let height = imageAspect > targetAspect ? 1 : imageAspect / targetAspect;
  const z = Math.min(3, Math.max(1, Number.isFinite(zoom) ? zoom : 1));
  width /= z;
  height /= z;
  return {
    x: clamp01(positionX) * (1 - width),
    y: clamp01(positionY) * (1 - height),
    width,
    height,
  };
}

/** Effective print resolution of the cropped region; below 150 DPI the customer is warned, never blocked. */
export function photoPrintQuality(imageWidthPx: number, imageHeightPx: number, crop: PhotoCrop, size: PhotoSizeId) {
  return photoQuality(imageWidthPx, imageHeightPx, crop, size);
}

/** The order/quote input for the current choices, or null while a locker station is still needed. */
export function photoOrderInput(documentId: string, crop: PhotoCrop, c: PhotoChoices): CreatePhotoOrderInput | null {
  if (c.fulfilment === 'locker' && !c.stationId) return null;
  return {
    documentId,
    photo: {
      size: c.size,
      finish: c.finish,
      quantity: Math.min(50, Math.max(1, Math.trunc(c.quantity) || 1)),
      crop,
      fulfilment: c.fulfilment,
      ...(c.fulfilment === 'locker' ? { stationId: c.stationId } : {}),
    },
  };
}

/**
 * Indicative fallback shown ONLY when the live quote API is unavailable, always labelled as such
 * in the UI. It reuses the earlier agreed pricing from the shared contracts (single-copy price
 * plus the delivery fee); pack pricing and the final total come from the quote API, and ordering
 * stays disabled until a live quote succeeds, so this figure is never charged.
 */
export function fallbackPhotoTotal(c: { size: PhotoSizeId; quantity: number; fulfilment: FulfilmentMethod }): Money {
  return quotePhotoPrint({
    size: c.size,
    quantity: Math.min(50, Math.max(1, Math.trunc(c.quantity) || 1)),
    fulfilment: c.fulfilment,
  });
}

/** Only network/5xx failures count as "quote unavailable" (fallback); 4xx answers are real problems to show. */
export function isQuoteUnavailable(status: number): boolean {
  return status === 0 || status >= 500;
}

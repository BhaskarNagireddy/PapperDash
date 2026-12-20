import { describe, expect, it } from 'vitest';
import { stripImageMetadata } from './metadata.js';

const segment = (marker: number, payload: Buffer) => {
  const len = Buffer.alloc(2);
  len.writeUInt16BE(payload.length + 2);
  return Buffer.concat([Buffer.from([0xff, marker]), len, payload]);
};

/** EXIF APP1 payload with an orientation entry plus a GPS-ish string that must not survive stripping. */
function exifPayload(orientation: number): Buffer {
  const tiff = Buffer.alloc(8 + 2 + 12 + 4 + 32);
  tiff.write('II', 0, 'latin1');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0112, 10);
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(orientation, 18);
  tiff.write('GPS 59.3293 18.0686 GPSDATA', 26, 'latin1');
  return Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
}

const SOS_AND_DATA = Buffer.concat([segment(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([0x12, 0x34, 0xff, 0xd9])]);

function jpeg(orientation: number): Buffer {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from('JFIF\0', 'latin1')),
    segment(0xe1, exifPayload(orientation)),
    segment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>GPSDATA</x:xmpmeta>', 'latin1')),
    segment(0xfe, Buffer.from('a private comment', 'latin1')),
    segment(0xdb, Buffer.alloc(64, 1)), // quantization table: kept
    SOS_AND_DATA,
  ]);
}

describe('stripImageMetadata (JPEG)', () => {
  it('drops EXIF, XMP and comments but keeps image segments and scan data', () => {
    const out = stripImageMetadata(jpeg(1), 'jpeg');
    expect(out.includes(Buffer.from('GPSDATA'))).toBe(false);
    expect(out.includes(Buffer.from('private comment'))).toBe(false);
    expect(out.includes(Buffer.from('JFIF'))).toBe(true);
    expect(out.subarray(out.length - SOS_AND_DATA.length).equals(SOS_AND_DATA)).toBe(true);
    // Orientation 1 needs no EXIF at all.
    expect(out.includes(Buffer.from('Exif'))).toBe(false);
  });

  it('keeps only the orientation when it is not 1, so photos print the right way up', () => {
    const out = stripImageMetadata(jpeg(6), 'jpeg');
    expect(out.includes(Buffer.from('GPSDATA'))).toBe(false);
    expect(out.includes(Buffer.from('Exif\0\0', 'latin1'))).toBe(true);
    // Stripping again is a no-op (the minimal segment round-trips).
    expect(stripImageMetadata(out, 'jpeg').equals(out)).toBe(true);
  });

  it('rejects malformed JPEGs instead of passing them through unstripped', () => {
    expect(() => stripImageMetadata(Buffer.from([0xff, 0xd8, 0x00, 0x01]), 'jpeg')).toThrow();
    expect(() => stripImageMetadata(Buffer.from('not a jpeg'), 'jpeg')).toThrow();
    expect(() => stripImageMetadata(Buffer.concat([Buffer.from([0xff, 0xd8]), segment(0xe1, Buffer.from('Exif'))]), 'jpeg')).toThrow(/without image data/);
  });
});

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]); // CRC unchecked by the stripper
}

describe('stripImageMetadata (PNG)', () => {
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', Buffer.alloc(13)),
    pngChunk('eXIf', Buffer.from('GPS GPSDATA', 'latin1')),
    pngChunk('tEXt', Buffer.from('Comment\0GPSDATA', 'latin1')),
    pngChunk('iTXt', Buffer.from('XML:com.adobe.xmp\0GPSDATA', 'latin1')),
    pngChunk('tIME', Buffer.alloc(7)),
    pngChunk('IDAT', Buffer.from([1, 2, 3])),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);

  it('drops metadata chunks and keeps image chunks verbatim', () => {
    const out = stripImageMetadata(png, 'png');
    expect(out.includes(Buffer.from('GPSDATA'))).toBe(false);
    expect(out.includes(Buffer.from('IHDR'))).toBe(true);
    expect(out.includes(Buffer.from('IDAT'))).toBe(true);
    expect(out.includes(Buffer.from('IEND'))).toBe(true);
    expect(stripImageMetadata(out, 'png').equals(out)).toBe(true);
  });

  it('rejects malformed PNGs', () => {
    expect(() => stripImageMetadata(Buffer.from('not a png at all'), 'png')).toThrow();
    expect(() => stripImageMetadata(png.subarray(0, png.length - 10), 'png')).toThrow();
  });
});

/**
 * EXIF/metadata stripping for uploaded images, run before the printable PDF is made so the copy a station
 * prints carries no GPS location, camera serial, timestamps or comments from the customer's phone.
 * The original upload is untouched in encrypted storage and deleted on the normal retention schedule;
 * only the print copy is stripped. Pure byte surgery: pixels are never decoded or re-encoded.
 *
 * JPEG: APP1 (EXIF/XMP), APP13 (Photoshop IRB) and COM segments are dropped. If EXIF carried an
 * orientation other than 1, a minimal EXIF segment with only that orientation is kept, so the photo
 * still prints the right way up without any of the other tags.
 * PNG: eXIf, tEXt, iTXt, zTXt and tIME chunks are dropped; everything else is copied verbatim.
 * Malformed input throws, and the processor rejects the file as corrupt rather than printing it unstripped.
 */
export function stripImageMetadata(file: Buffer, type: 'jpeg' | 'png'): Buffer {
  return type === 'jpeg' ? stripJpeg(file) : stripPng(file);
}

function stripPng(file: Buffer): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (file.length < signature.length || !file.subarray(0, signature.length).equals(signature)) throw new Error('not a PNG');
  const drop = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);
  const parts: Buffer[] = [signature];
  let offset = signature.length;
  let sawIend = false;
  while (offset < file.length) {
    if (offset + 8 > file.length) throw new Error('truncated PNG chunk');
    const length = file.readUInt32BE(offset);
    const type = file.subarray(offset + 4, offset + 8).toString('latin1');
    const end = offset + 12 + length; // length + type + data + CRC
    if (end > file.length) throw new Error('truncated PNG chunk');
    if (!drop.has(type)) parts.push(file.subarray(offset, end));
    offset = end;
    if (type === 'IEND') {
      sawIend = true;
      break;
    }
  }
  if (!sawIend) throw new Error('PNG without IEND');
  return Buffer.concat(parts);
}

function stripJpeg(file: Buffer): Buffer {
  if (file.length < 2 || file[0] !== 0xff || file[1] !== 0xd8) throw new Error('not a JPEG');
  const parts: Buffer[] = [file.subarray(0, 2)];
  let offset = 2;
  let orientation: number | null = null;
  while (offset < file.length) {
    if (file[offset] !== 0xff) throw new Error('malformed JPEG segment');
    // Skip padding 0xFF bytes before the marker.
    let markerAt = offset + 1;
    while (markerAt < file.length && file[markerAt] === 0xff) markerAt++;
    if (markerAt >= file.length) throw new Error('truncated JPEG');
    const marker = file[markerAt]!;
    if (marker === 0xda) {
      // Start of scan: the compressed image data follows, copied verbatim to the end.
      parts.push(file.subarray(offset));
      return finishJpeg(parts, orientation);
    }
    if (marker === 0xd9) {
      parts.push(file.subarray(offset, markerAt + 1));
      return finishJpeg(parts, orientation);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      // Standalone markers carry no length.
      parts.push(file.subarray(offset, markerAt + 1));
      offset = markerAt + 1;
      continue;
    }
    if (markerAt + 3 > file.length) throw new Error('truncated JPEG segment');
    const length = file.readUInt16BE(markerAt + 1);
    if (length < 2 || markerAt + 1 + length > file.length) throw new Error('malformed JPEG segment length');
    const segment = file.subarray(offset, markerAt + 1 + length);
    const payload = file.subarray(markerAt + 3, markerAt + 1 + length);
    if (marker === 0xe1) {
      // APP1: EXIF or XMP. Dropped either way; only the orientation survives (rebuilt below).
      orientation ??= exifOrientation(payload);
    } else if (marker === 0xed || marker === 0xfe) {
      // APP13 (Photoshop IRB, can carry captions/credits) and COM (free-text comment): dropped.
    } else {
      parts.push(segment);
    }
    offset = markerAt + 1 + length;
  }
  throw new Error('JPEG without image data');
}

function finishJpeg(parts: Buffer[], orientation: number | null): Buffer {
  if (orientation && orientation !== 1) {
    // Re-insert a minimal EXIF segment (orientation only) right after SOI.
    parts.splice(1, 0, minimalExifSegment(orientation));
  }
  return Buffer.concat(parts);
}

/** Orientation (tag 0x0112) from an EXIF APP1 payload, or null when absent/unreadable. */
function exifOrientation(payload: Buffer): number | null {
  if (payload.length < 14 || payload.subarray(0, 6).toString('latin1') !== 'Exif\0\0') return null;
  const tiff = payload.subarray(6);
  const little = tiff.subarray(0, 2).toString('latin1') === 'II';
  if (!little && tiff.subarray(0, 2).toString('latin1') !== 'MM') return null;
  const u16 = (at: number) => (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at: number) => (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  try {
    if (u16(2) !== 42) return null;
    const ifd = u32(4);
    if (ifd + 2 > tiff.length) return null;
    const entries = u16(ifd);
    for (let i = 0; i < entries; i++) {
      const at = ifd + 2 + i * 12;
      if (at + 12 > tiff.length) return null;
      if (u16(at) === 0x0112 && u16(at + 2) === 3 && u32(at + 4) >= 1) {
        const value = u16(at + 8);
        return value >= 1 && value <= 8 ? value : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** APP1 segment holding a TIFF header and a single IFD entry: orientation, nothing else. */
function minimalExifSegment(orientation: number): Buffer {
  const payload = Buffer.alloc(6 + 8 + 2 + 12 + 4);
  payload.write('Exif\0\0', 0, 'latin1');
  payload.write('II', 6, 'latin1');
  payload.writeUInt16LE(42, 8);
  payload.writeUInt32LE(8, 10); // IFD0 right after the header
  payload.writeUInt16LE(1, 14); // one entry
  payload.writeUInt16LE(0x0112, 16); // orientation tag
  payload.writeUInt16LE(3, 18); // SHORT
  payload.writeUInt32LE(1, 20); // count
  payload.writeUInt16LE(orientation, 24);
  payload.writeUInt32LE(0, 28); // no next IFD
  const segment = Buffer.alloc(4 + payload.length);
  segment[0] = 0xff;
  segment[1] = 0xe1;
  segment.writeUInt16BE(payload.length + 2, 2);
  payload.copy(segment, 4);
  return segment;
}

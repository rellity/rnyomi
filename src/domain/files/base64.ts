const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 for data URIs (domain-side; no platform globals). */
export function toBase64(b: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < b.length; i += 3) {
    const n = (b[i]! << 16) | (b[i + 1]! << 8) | b[i + 2]!;
    out += A[n >> 18]! + A[(n >> 12) & 63]! + A[(n >> 6) & 63]! + A[n & 63]!;
  }
  if (i < b.length) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8);
    out += A[n >> 18]! + A[(n >> 12) & 63]! + (i + 1 < b.length ? A[(n >> 6) & 63]! : '=') + '=';
  }
  return out;
}

/** Decodes standard base64 (padding optional, whitespace ignored). */
export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/[\s=]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const v = [0, 1, 2, 3].map((k) => (i + k < clean.length ? A.indexOf(clean[i + k]!) : 0));
    if (v.some((x) => x < 0)) throw new Error('invalid base64');
    const n = (v[0]! << 18) | (v[1]! << 12) | (v[2]! << 6) | v[3]!;
    if (o < out.length) out[o++] = n >> 16;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

/** RDR-10 magic-byte sniffing. */
export function sniffImageMime(b: Uint8Array): string | null {
  const at = (i: number, ...v: number[]) => v.every((x, j) => b[i + j] === x);
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  if (at(4, 0x66, 0x74, 0x79, 0x70)) {
    const brand = String.fromCharCode(...b.subarray(8, 12));
    if (brand.startsWith('avi')) return 'image/avif';
    if (brand.startsWith('hei') || brand.startsWith('mif')) return 'image/heif';
  }
  if (at(0, 0xff, 0x0a) || at(0, 0, 0, 0, 0x0c, 0x4a, 0x58, 0x4c, 0x20)) return 'image/jxl';
  return null;
}

/**
 * RDR-10: whether GIF or WebP bytes hold more than one frame. GIFs are walked
 * block by block and stop counting at the second image; WebP reads the VP8X
 * animation flag. Other formats, or bytes that end early, count as still.
 */
export function isAnimatedImage(b: Uint8Array): boolean {
  const mime = sniffImageMime(b);
  if (mime === 'image/webp') {
    // RIFF....WEBPVP8X then a 4-byte size; the flags byte follows. Bit 1 = animation.
    return b.length > 20 && b[12] === 0x56 && b[13] === 0x50 && b[14] === 0x38 && b[15] === 0x58 && ((b[20] ?? 0) & 0x02) !== 0;
  }
  if (mime !== 'image/gif') return false;
  let i = 13;
  const flags = b[10] ?? 0;
  if (flags & 0x80) i += 3 * (1 << ((flags & 0x07) + 1)); // global colour table
  const skipSubBlocks = () => {
    while (i < b.length) {
      const n = b[i] ?? 0;
      i += 1;
      if (n === 0) return;
      i += n;
    }
  };
  let frames = 0;
  while (i < b.length) {
    const block = b[i];
    if (block === 0x2c) {
      frames += 1;
      if (frames > 1) return true;
      const f = b[i + 9] ?? 0;
      i += 10;
      if (f & 0x80) i += 3 * (1 << ((f & 0x07) + 1)); // local colour table
      i += 1; // LZW minimum code size
      skipSubBlocks();
    } else if (block === 0x21) {
      i += 2; // introducer and label
      skipSubBlocks();
    } else {
      return false; // trailer (0x3b) or something unexpected
    }
  }
  return false;
}

/** Pixel size of a JPEG, PNG, GIF or WebP from its header; null when unknown. */
export function imageDimensions(b: Uint8Array): { width: number; height: number } | null {
  const u16be = (i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
  const u16le = (i: number) => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8);
  const u24le = (i: number) => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8) | ((b[i + 2] ?? 0) << 16);
  const u32be = (i: number) => (((b[i] ?? 0) << 24) >>> 0) + (((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0));
  const mime = sniffImageMime(b);
  if (mime === 'image/png') return b.length >= 24 ? { width: u32be(16), height: u32be(20) } : null;
  if (mime === 'image/gif') return b.length >= 10 ? { width: u16le(6), height: u16le(8) } : null;
  if (mime === 'image/webp') {
    const chunk = String.fromCharCode(b[12] ?? 0, b[13] ?? 0, b[14] ?? 0, b[15] ?? 0);
    if (chunk === 'VP8X' && b.length >= 30) return { width: u24le(24) + 1, height: u24le(27) + 1 };
    if (chunk === 'VP8 ' && b.length >= 30) return { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff };
    if (chunk === 'VP8L' && b.length >= 25) {
      const v = (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24);
      return { width: (v & 0x3fff) + 1, height: ((v >>> 14) & 0x3fff) + 1 };
    }
    return null;
  }
  if (mime === 'image/jpeg') {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1] ?? 0;
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      // Start-of-frame markers (not DHT 0xC4, JPG 0xC8, DAC 0xCC) hold the size.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { width: u16be(i + 7), height: u16be(i + 5) };
      }
      i += 2 + u16be(i + 2);
    }
  }
  return null;
}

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

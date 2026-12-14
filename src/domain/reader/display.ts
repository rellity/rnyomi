/**
 * Pure display rules for the reader: dual-page split, zoom/pan clamping,
 * crop-border layout, brightness and colour overlays, volume keys and
 * orientation (docs/spec/05-features/reader.md, display settings).
 */

// ---- dual-page split (reader.dualPageSplit = auto) ---------------------------------------

export type Half = 'left' | 'right';
export interface DisplayItem {
  /** Index into the chapter's page list. */
  page: number;
  /** Set when a landscape spread is shown as two items. */
  half?: Half;
  /** reader.stitchPages: the item shows pages `page`..`last` joined top to bottom. */
  last?: number;
}

/** A page is a spread when it is wider than tall (with a small tolerance). */
export const isSpread = (w: number, h: number) => w > h * 1.1;

/**
 * Expands spreads into two items in reading order: right half first for RTL,
 * left half first otherwise. Pages with unknown size stay whole.
 */
export function displayItems(
  pageCount: number,
  sizes: ReadonlyMap<number, { w: number; h: number }>,
  split: boolean,
  rtl: boolean,
  stitch = 0,
  stitchOffset = 0,
): DisplayItem[] {
  const out: DisplayItem[] = [];
  if (stitch >= 2) {
    // RDR-21: sources that cut one page into slices; every `stitch` pages are shown as one,
    // after `stitchOffset` leading pages (covers, credits) that stay on their own.
    const lead = Math.min(Math.max(0, stitchOffset), pageCount);
    for (let i = 0; i < lead; i++) out.push({ page: i });
    for (let i = lead; i < pageCount; i += stitch) {
      const last = Math.min(i + stitch - 1, pageCount - 1);
      out.push(last > i ? { page: i, last } : { page: i });
    }
    return out;
  }
  for (let i = 0; i < pageCount; i++) {
    const s = sizes.get(i);
    if (split && s && isSpread(s.w, s.h)) {
      out.push({ page: i, half: rtl ? 'right' : 'left' }, { page: i, half: rtl ? 'left' : 'right' });
    } else out.push({ page: i });
  }
  return out;
}

/** The first display item of a page (for seeking and restoring position). */
export const itemOfPage = (items: readonly DisplayItem[], page: number) => {
  const i = items.findIndex((d) => page >= d.page && page <= (d.last ?? d.page));
  return i < 0 ? Math.max(0, Math.min(items.length - 1, page)) : i;
};

// ---- zoom (RDR-05) --------------------------------------------------------------------

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 5;
export const DOUBLE_TAP_ZOOM = 2;

export const clampScale = (s: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, s));

/**
 * Translation limits for content of size (w, h) centred in a (w, h) viewport
 * at `scale` (transform origin at the centre).
 */
export function panLimits(scale: number, w: number, h: number) {
  return { x: Math.max(0, (w * scale - w) / 2), y: Math.max(0, (h * scale - h) / 2) };
}

export const clampPan = (v: number, limit: number) => Math.min(limit, Math.max(-limit, v));

/**
 * RDR-05: a horizontal swipe while zoomed pans; once the image is at its edge
 * and the finger keeps going past `overscroll` px, the page changes. Returns
 * the direction in screen terms, or null.
 */
export function edgeSwipe(tx: number, dx: number, limit: number, overscroll = 48): 'left' | 'right' | null {
  const atLeftEdge = tx >= limit - 0.5; // content shifted fully right: its left edge is visible
  const atRightEdge = tx <= -limit + 0.5;
  if (dx > overscroll && atLeftEdge) return 'right'; // finger moves right → previous in LTR
  if (dx < -overscroll && atRightEdge) return 'left';
  return null;
}

/**
 * Translation so that point (px, py) of the viewport stays under the finger
 * when zooming from `from` to `to` (double-tap at the tap point).
 */
export function zoomAt(px: number, py: number, w: number, h: number, from: { scale: number; x: number; y: number }, to: number) {
  const cx = px - w / 2;
  const cy = py - h / 2;
  const k = to / from.scale;
  const lim = panLimits(to, w, h);
  return { scale: to, x: clampPan(cx - (cx - from.x) * k, lim.x), y: clampPan(cy - (cy - from.y) * k, lim.y) };
}

// ---- crop borders ---------------------------------------------------------------------

export interface Crop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const NO_CROP: Crop = { left: 0, top: 0, right: 0, bottom: 0 };

/**
 * Lays out an image (natural size iw × ih) so that only its cropped region is
 * visible, fitted ("contain") into a box (bw × bh). Optionally shows one half
 * of a spread. The returned image style is relative to an overflow-hidden
 * frame of size (frameW × frameH), centred in the box.
 */
export function croppedLayout(iw: number, ih: number, crop: Crop, bw: number, bh: number, half?: Half, fit: 'contain' | 'width' = 'contain') {
  let left = crop.left;
  let right = crop.right;
  const visW = 1 - crop.left - crop.right;
  if (half === 'left') right = crop.right + visW / 2;
  if (half === 'right') left = crop.left + visW / 2;
  const cw = iw * (1 - left - right);
  const ch = ih * (1 - crop.top - crop.bottom);
  const scale = fit === 'width' ? bw / cw : Math.min(bw / cw, bh / ch);
  const frameW = cw * scale;
  const frameH = ch * scale;
  return {
    frameW,
    frameH,
    image: { width: iw * scale, height: ih * scale, left: -iw * left * scale, top: -ih * crop.top * scale },
  };
}

// ---- overlays -------------------------------------------------------------------------

/** reader.brightness (−75…+100): dim with black below 0, lift with a white screen layer above. */
export function brightnessOverlay(b: { enabled: boolean; value: number }): { color: string; opacity: number; blend?: 'screen' } | null {
  if (!b.enabled || b.value === 0) return null;
  if (b.value < 0) return { color: '#000000', opacity: Math.min(0.75, -b.value / 100) };
  return { color: '#ffffff', opacity: Math.min(0.5, b.value / 200), blend: 'screen' };
}

/** reader.colorFilter: `#RRGGBBAA` → rgba() colour and a CSS mix-blend mode. */
export function colorFilterOverlay(f: { enabled: boolean; rgba: string; blend: string }): { color: string; blend?: string } | null {
  if (!f.enabled) return null;
  const n = (i: number) => parseInt(f.rgba.slice(i, i + 2), 16);
  const a = n(7) / 255;
  if (a === 0) return null;
  return { color: `rgba(${n(1)},${n(3)},${n(5)},${a.toFixed(3)})`, ...(f.blend !== 'default' ? { blend: f.blend } : {}) };
}

/** reader.grayscale / reader.invert as an RN `filter` list. */
export function pageFilters(grayscale: boolean, invert: boolean): ({ grayscale: number } | { invert: number })[] {
  return [...(grayscale ? [{ grayscale: 1 }] : []), ...(invert ? [{ invert: 1 }] : [])];
}

/** reader.background = auto: black or white by the page edge brightness. */
export function autoBackground(edgeHex: string | null): string {
  if (!edgeHex || !/^#[0-9a-fA-F]{6}$/.test(edgeHex)) return '#000';
  const v = (i: number) => parseInt(edgeHex.slice(i, i + 2), 16);
  const luma = 0.2126 * v(1) + 0.7152 * v(3) + 0.0722 * v(5);
  return luma > 140 ? '#fff' : '#000';
}

// ---- volume keys ----------------------------------------------------------------------

/** Vol-down = next, vol-up = prev; `invert` swaps them. */
export const volumeAction = (key: 'up' | 'down', invert: boolean): 'next' | 'prev' =>
  (key === 'down') !== invert ? 'next' : 'prev';

// ---- large pages (ARC-04) -------------------------------------------------------------

/** Above this many pixels on a side, a page is shown as region-decoded slices. */
export const MAX_DECODE_SIDE = 4096;

export const needsSlicing = (w: number, h: number) => h > MAX_DECODE_SIDE || w > MAX_DECODE_SIDE;

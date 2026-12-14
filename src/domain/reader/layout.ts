/** Pure layout helpers for the page view: tile descrambling and tap zones. */
import type { ReaderMode } from '../settings/registry';

export interface TileRect {
  /** Where the tile goes in the output image. */
  dx: number;
  dy: number;
  w: number;
  h: number;
  /** Where it is in the scrambled image. */
  sx: number;
  sy: number;
}

/**
 * Spec 04 §4.6 tiles: the image is a `cols × rows` grid in row-major order,
 * and `order[i]` is the index of the scrambled tile that belongs at output
 * position `i`. An order with the wrong length or repeated or out-of-range
 * entries is treated as the identity.
 */
export function tileRects(width: number, height: number, cols: number, rows: number, order: readonly number[]): TileRect[] {
  const n = cols * rows;
  const valid = order.length === n && new Set(order).size === n && order.every((o) => Number.isInteger(o) && o >= 0 && o < n);
  const w = width / cols;
  const h = height / rows;
  const out: TileRect[] = [];
  for (let i = 0; i < n; i++) {
    const src = valid ? order[i]! : i;
    out.push({ dx: (i % cols) * w, dy: Math.floor(i / cols) * h, w, h, sx: (src % cols) * w, sy: Math.floor(src / cols) * h });
  }
  return out;
}

export type TapAction = 'prev' | 'next' | 'menu';
export type TapLayout = 'default' | 'l_shaped' | 'kindle' | 'edge' | 'disabled';
export type TapInvert = 'none' | 'horizontal' | 'vertical' | 'both';

const GRIDS: Record<Exclude<TapLayout, 'disabled'>, TapAction[][]> = {
  default: [
    ['prev', 'menu', 'next'],
    ['prev', 'menu', 'next'],
    ['prev', 'menu', 'next'],
  ],
  l_shaped: [
    ['prev', 'prev', 'prev'],
    ['prev', 'menu', 'next'],
    ['next', 'next', 'next'],
  ],
  kindle: [
    ['prev', 'menu', 'next'],
    ['prev', 'next', 'next'],
    ['prev', 'next', 'next'],
  ],
  edge: [
    ['next', 'menu', 'next'],
    ['next', 'prev', 'next'],
    ['next', 'prev', 'next'],
  ],
};

/** The 3×3 tap grid after mode and inversion are applied (for the zone overlay). */
export function tapGrid(layout: TapLayout, invert: TapInvert, mode: ReaderMode): TapAction[][] {
  if (layout === 'disabled') return [0, 1, 2].map(() => ['menu', 'menu', 'menu'] as TapAction[]);
  let g = GRIDS[layout].map((r) => [...r]);
  const flipH = (invert === 'horizontal' || invert === 'both') !== (mode === 'paged_rtl' && layout === 'default');
  if (flipH) g = g.map((r) => [...r].reverse());
  if (invert === 'vertical' || invert === 'both') g = [...g].reverse();
  return g;
}

/** Maps a tap at (x, y) in a w×h viewport to an action. */
export function tapAction(layout: TapLayout, invert: TapInvert, mode: ReaderMode, x: number, y: number, w: number, h: number): TapAction {
  const col = Math.min(2, Math.max(0, Math.floor((x / w) * 3)));
  const row = Math.min(2, Math.max(0, Math.floor((y / h) * 3)));
  return tapGrid(layout, invert, mode)[row]![col]!;
}

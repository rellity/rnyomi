/**
 * TRN-03: where the model's boxes land on the page. Claude reads an image larger than its
 * limits at a smaller size, and gives coordinates in that size; this is the API's
 * documented rule (vision-coordinates), so boxes can be scaled back to the page.
 */

/** Claude 4.7 and later (Opus 5.5, Sonnet 5.5, Haiku 5.5): the high-resolution tier. */
export const CLAUDE_MAX_EDGE = 2576;
export const CLAUDE_MAX_TOKENS = 4784;

/** Python's round(): halves go to the even neighbour, as the API rounds. */
function roundHalfEven(v: number): number {
  const f = Math.floor(v);
  const d = v - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/** The size Claude resizes an image to (before padding). */
export function claudeResizedSize(width: number, height: number, maxEdge = CLAUDE_MAX_EDGE, maxTokens = CLAUDE_MAX_TOKENS): { width: number; height: number } {
  const fits = (w: number, h: number) =>
    Math.ceil(w / 28) * 28 <= maxEdge && Math.ceil(h / 28) * 28 <= maxEdge && Math.ceil(w / 28) * Math.ceil(h / 28) <= maxTokens;
  if (fits(width, height)) return { width, height };
  if (height > width) {
    const r = claudeResizedSize(height, width, maxEdge, maxTokens);
    return { width: r.height, height: r.width };
  }
  const aspect = width / height;
  let lo = 1;
  let hi = width;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid, Math.max(roundHalfEven(mid / aspect), 1))) lo = mid;
    else hi = mid;
  }
  return { width: lo, height: Math.max(roundHalfEven(lo / aspect), 1) };
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Scales a box from the size the model saw to the page's own size, clamped inside it. */
export function toPageBox(b: Box, seen: { width: number; height: number }, page: { width: number; height: number }): Box {
  const sx = page.width / seen.width;
  const sy = page.height / seen.height;
  const clamp = (v: number, max: number) => Math.min(Math.max(0, v), max);
  const x = clamp(b.x, seen.width);
  const y = clamp(b.y, seen.height);
  const w = clamp(b.width, seen.width - x);
  const h = clamp(b.height, seen.height - y);
  return { x: x * sx, y: y * sy, width: w * sx, height: h * sy };
}

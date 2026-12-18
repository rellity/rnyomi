/** TRN-04: sizing translated text to its box (an estimate: no text measuring in the domain). */

/** Average glyph width as a share of the font size, and line height. */
const CHAR_W = 0.55;
const LINE_H = 1.2;

/** The largest font size from `max` down to `min` whose wrapped text fits in w×h; `min` if none does. */
export function fitFontSize(text: string, w: number, h: number, max = 22, min = 7): number {
  const words = text.split(/\s+/).filter(Boolean);
  for (let f = max; f > min; f--) {
    if (linesNeeded(words, w, f) * f * LINE_H <= h) return f;
  }
  return min;
}

function linesNeeded(words: string[], w: number, f: number): number {
  const perLine = Math.max(1, Math.floor(w / (f * CHAR_W)));
  let lines = 1;
  let used = 0;
  for (const word of words) {
    // A word longer than a line wraps onto several (CJK text has no spaces).
    if (word.length > perLine) {
      if (used) lines++;
      lines += Math.ceil(word.length / perLine) - 1;
      used = word.length % perLine;
      continue;
    }
    const need = used ? used + 1 + word.length : word.length;
    if (need > perLine) {
      lines++;
      used = word.length;
    } else used = need;
  }
  return lines;
}

/** Where an image of size W×H sits inside a box of size w×h for a resize mode. */
export function imageRect(W: number, H: number, w: number, h: number, mode: 'contain' | 'cover' | 'center'): { left: number; top: number; width: number; height: number } {
  const fit = Math.min(w / W, h / H);
  const s = mode === 'cover' ? Math.max(w / W, h / H) : mode === 'center' ? Math.min(1, fit) : fit;
  const width = W * s;
  const height = H * s;
  return { left: (w - width) / 2, top: (h - height) / 2, width, height };
}

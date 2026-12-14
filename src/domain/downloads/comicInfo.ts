/** Minimal ComicInfo.xml writer (DL-04 step 5) and reader (local source metadata, LOC-03). */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');

export interface ComicInfo {
  series?: string;
  title?: string;
  number?: string;
  writer?: string;
  penciller?: string;
  genre?: string;
  summary?: string;
  web?: string;
}

const TAGS: [keyof ComicInfo, string][] = [
  ['series', 'Series'],
  ['title', 'Title'],
  ['number', 'Number'],
  ['writer', 'Writer'],
  ['penciller', 'Penciller'],
  ['genre', 'Genre'],
  ['summary', 'Summary'],
  ['web', 'Web'],
];

export function writeComicInfo(info: ComicInfo): string {
  const body = TAGS.filter(([k]) => info[k] !== undefined && info[k] !== '')
    .map(([k, tag]) => `  <${tag}>${esc(info[k]!)}</${tag}>`)
    .join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">\n${body}\n</ComicInfo>\n`;
}

export function parseComicInfo(xml: string): ComicInfo {
  const out: ComicInfo = {};
  for (const [k, tag] of TAGS) {
    const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
    if (m) out[k] = unesc(m[1]!.trim());
  }
  return out;
}

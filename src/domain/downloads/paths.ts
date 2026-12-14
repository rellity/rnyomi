/** Download path rules (DAT-09, DL-04). */

const utf8Length = (s: string) => {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
};

/** DAT-09: replace reserved and control characters, trim dots and spaces, cap at 120 UTF-8 bytes. */
export function sanitizeSegment(name: string, fallback = '_'): string {
  let s = name.replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '');
  if (utf8Length(s) > 120) {
    let out = '';
    for (const ch of s) {
      if (utf8Length(out + ch) > 120) break;
      out += ch;
    }
    s = out.replace(/[\s.]+$/g, '');
  }
  return s || fallback;
}

/** DAT-09 chapter directory name (without the collision suffix). */
export function chapterDirName(c: { name: string; scanlator: string | null }): string {
  return sanitizeSegment(c.scanlator ? `${c.scanlator}_${c.name}` : c.name);
}

/** DAT-09: unique among `taken` (case-insensitive), appending `_<chapterId>` on collision. */
export function uniqueChapterDir(base: string, chapterId: number, taken: Iterable<string>): string {
  const set = new Set([...taken].map((t) => t.toLowerCase()));
  return set.has(base.toLowerCase()) ? `${base}_${chapterId}` : base;
}

/** DL-04 page file name: 1-based, 3 digits (4 when there are more than 999 pages). */
export function pageFileName(index: number, total: number, ext: string): string {
  return `${String(index + 1).padStart(total > 999 ? 4 : 3, '0')}.${ext}`;
}

export const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/heif': 'heif',
  'image/jxl': 'jxl',
};

export const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'heif', 'heic', 'jxl']);

export const isImageName = (n: string) => IMAGE_EXTS.has(n.slice(n.lastIndexOf('.') + 1).toLowerCase());

/** LOC-02 natural, case-insensitive sort. */
export const naturalCompare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;

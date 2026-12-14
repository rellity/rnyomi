/** Pure chapter logic: number fallback, reading order, resume and display order. */
import type { TriState } from '../settings/registry';
import type { Chapter, ChapterFilter, ChapterSort } from './types';

const NUMBER_PATTERNS = [
  /\bch(?:apter|ap)?\.?\s*(\d+(?:\.\d+)?)/i,
  /\bepisode\.?\s*(\d+(?:\.\d+)?)/i,
  /\bep\.?\s*(\d+(?:\.\d+)?)/i,
  /#\s*(\d+(?:\.\d+)?)/,
  /^\s*(\d+(?:\.\d+)?)\b/,
];

/** DAT-06 step 2: chapter number from the name, or -1. */
export function parseChapterNumber(name: string): number {
  // Volume numbers must not be read as chapter numbers.
  const cleaned = name.replace(/\bvol(?:ume)?\.?\s*\d+(?:\.\d+)?/gi, ' ');
  for (const re of NUMBER_PATTERNS) {
    const m = re.exec(cleaned);
    if (m) return Number(m[1]);
  }
  return -1;
}

/**
 * DET-05: ascending number, ties by source order reversed (oldest first).
 * A chapter with no number (-1) takes the number of the next-older numbered
 * chapter in source order, so extras stay next to their neighbours and the
 * ordering is total.
 */
export function readingOrder(chapters: readonly Chapter[]): Chapter[] {
  const visible = chapters.filter((c) => c.removedAt === 0 || c.downloaded);
  const bySourceOldestFirst = visible.slice().sort((a, b) => b.sourceOrder - a.sourceOrder);
  const effective = new Map<number, number>();
  let last = -1;
  for (const c of bySourceOldestFirst) {
    if (c.number >= 0) last = c.number;
    effective.set(c.id, c.number >= 0 ? c.number : last);
  }
  return bySourceOldestFirst.sort((a, b) => effective.get(a.id)! - effective.get(b.id)! || b.sourceOrder - a.sourceOrder);
}

export type ResumeState =
  | { kind: 'none' }
  | { kind: 'start'; chapter: Chapter }
  | { kind: 'resume'; chapter: Chapter }
  | { kind: 'again'; chapter: Chapter };

/** DET-05 FAB state. */
export function resumeState(chapters: readonly Chapter[]): ResumeState {
  const order = readingOrder(chapters);
  const first = order[0];
  if (!first) return { kind: 'none' };
  if (order.every((c) => c.read)) return { kind: 'again', chapter: first };
  if (!order.some((c) => c.read || c.lastPageRead > 0)) return { kind: 'start', chapter: first };
  // First unread chapter that is in progress or follows the last read one.
  const lastRead = order.reduce((acc, c, i) => (c.read ? i : acc), -1);
  const pick = order.find((c, i) => !c.read && (c.lastPageRead > 0 || (lastRead >= 0 && i > lastRead)));
  return { kind: 'resume', chapter: pick ?? order.find((c) => !c.read)! };
}

/** DET-02: chapters before `chapterId` in reading order. */
export function previousInReadingOrder(chapters: readonly Chapter[], chapterId: number): Chapter[] {
  const order = readingOrder(chapters);
  const i = order.findIndex((c) => c.id === chapterId);
  return i <= 0 ? [] : order.slice(0, i);
}

const tri = (state: TriState | undefined, value: boolean) =>
  !state || state === 'ignore' ? true : state === 'include' ? value : !value;

/** Display list for the details screen (DET-01): visible chapters, filtered and sorted. */
export function displayChapters(chapters: readonly Chapter[], sort: ChapterSort, filter: ChapterFilter): Chapter[] {
  const visible = chapters.filter(
    (c) =>
      (c.removedAt === 0 || c.downloaded) &&
      tri(filter.unread, !c.read) &&
      tri(filter.downloaded, c.downloaded) &&
      tri(filter.bookmarked, c.bookmark),
  );
  // "source" ascending is the plugin's own order (index 0 first, newest by convention).
  // "number"/"date" ascending are oldest first; ties fall back to reading order.
  const key = (c: Chapter): number =>
    sort.by === 'number' ? c.number : sort.by === 'date' ? c.uploadDate || c.dateFetched : c.sourceOrder;
  const tie = (a: Chapter, b: Chapter) => (sort.by === 'source' ? 0 : b.sourceOrder - a.sourceOrder);
  const sorted = visible.slice().sort((a, b) => key(a) - key(b) || tie(a, b));
  return sort.desc ? sorted.reverse() : sorted;
}

/** Display label for a chapter number. */
export const formatNumber = (n: number) => (n < 0 ? '' : Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

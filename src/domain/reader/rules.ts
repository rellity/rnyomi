/** Pure reader rules (docs/spec/05-features/reader.md). */
import { displayChapters, readingOrder } from '../library/chapters';
import type { Chapter, ChapterFilter } from '../library/types';
import type { ReaderMode } from '../settings/registry';

/** RDR-01. */
export const effectiveMode = (seriesMode: string | null, defaultMode: ReaderMode): ReaderMode =>
  (seriesMode as ReaderMode | null) ?? defaultMode;

export const isWebtoon = (m: ReaderMode) => m === 'webtoon' || m === 'webtoon_gaps';

/** RDR-19: unread with progress resumes there; otherwise page 0. */
export const startPage = (c: Pick<Chapter, 'read' | 'lastPageRead'>, pageCount: number) =>
  !c.read && c.lastPageRead > 0 ? Math.min(c.lastPageRead, Math.max(0, pageCount - 1)) : 0;

/**
 * RDR-17: next/previous chapter in reading order. Optionally skips read
 * chapters and chapters hidden by the series filter; chapters sharing a number
 * collapse to one, preferring the current chapter's scanlator.
 */
export function adjacentChapter(
  chapters: readonly Chapter[],
  currentId: number,
  dir: 1 | -1,
  opts: { skipRead: boolean; skipFiltered: boolean; filter: ChapterFilter },
): Chapter | null {
  const order = readingOrder(chapters);
  const current = order.find((c) => c.id === currentId);
  if (!current) return null;
  const visible = opts.skipFiltered
    ? new Set(displayChapters(chapters, { by: 'source', desc: false }, opts.filter).map((c) => c.id))
    : null;
  const i = order.indexOf(current);
  const candidates: Chapter[] = [];
  for (let j = i + dir; j >= 0 && j < order.length; j += dir) {
    const c = order[j]!;
    if (c.number >= 0 && c.number === current.number) continue; // same chapter, other scanlator
    if (opts.skipRead && c.read) continue;
    if (visible && !visible.has(c.id)) continue;
    if (candidates.length && candidates[0]!.number !== c.number) break;
    if (candidates.length && c.number < 0) break;
    candidates.push(c);
    if (c.number < 0) break;
  }
  if (!candidates.length) return null;
  return candidates.find((c) => c.scanlator === current.scanlator) ?? candidates[0]!;
}

export interface TransitionInfo {
  from: Chapter;
  to: Chapter | null;
  /** Chapters missing between them, when both numbers are known and jump by more than 1. */
  gap: number;
}

/** RDR-14. */
export function transitionInfo(from: Chapter, to: Chapter | null, dir: 1 | -1): TransitionInfo {
  let gap = 0;
  if (to && from.number >= 0 && to.number >= 0) {
    const diff = dir === 1 ? to.number - from.number : from.number - to.number;
    if (diff > 1) gap = Math.ceil(diff) - 1;
  }
  return { from, to, gap };
}

/** RDR-08: pages to load, in priority order: current, next N, previous 1. */
export function preloadOrder(current: number, pageCount: number, preload: number): number[] {
  const out = [current];
  for (let i = 1; i <= preload; i++) if (current + i < pageCount) out.push(current + i);
  if (current - 1 >= 0) out.push(current - 1);
  return out;
}

/** RDR-08: pages outside this window may be released. */
export const keepWindow = (current: number, preload: number) => ({ from: current - (preload + 2), to: current + preload + 2 });

export type DayGroup = { kind: 'today' } | { kind: 'yesterday' } | { kind: 'weekday'; day: number } | { kind: 'date'; date: Date };

/** HIS-01 day headers in local time. */
export function dayGroup(at: number, now: number): DayGroup {
  const startOf = (t: number) => {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const days = Math.round((startOf(now) - startOf(at)) / 86_400_000);
  if (days <= 0) return { kind: 'today' };
  if (days === 1) return { kind: 'yesterday' };
  if (days < 7) return { kind: 'weekday', day: new Date(at).getDay() };
  return { kind: 'date', date: new Date(startOf(at)) };
}

/**
 * HIS-02 / RDR-20: what *Resume* opens for a chapter from history: the chapter
 * itself if unread, otherwise the next one in reading order; null when none.
 */
export function resumeTarget(
  chapters: readonly Chapter[],
  chapterId: number,
  opts: { skipRead: boolean; skipFiltered: boolean; filter: ChapterFilter },
): Chapter | null {
  const c = chapters.find((x) => x.id === chapterId);
  if (!c) return null;
  if (!c.read) return c;
  return adjacentChapter(chapters, chapterId, 1, opts);
}

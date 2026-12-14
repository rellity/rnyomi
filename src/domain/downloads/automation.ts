/** Auto-download rules (downloads.md › Auto download) and "next N unread". */
import { readingOrder } from '../library/chapters';
import type { Chapter, LibraryRepository } from '../library/types';
import type { LibraryRefreshSummary } from '../library/SeriesService';

/** The next `n` unread, not yet downloaded chapters after `afterId` (or from the start) in reading order. */
export function nextUnread(chapters: readonly Chapter[], n: number, afterId?: number): Chapter[] {
  const order = readingOrder(chapters);
  const start = afterId === undefined ? 0 : order.findIndex((c) => c.id === afterId) + 1;
  if (afterId !== undefined && start === 0) return [];
  return order.slice(start).filter((c) => !c.read && !c.downloaded && c.removedAt === 0).slice(0, n);
}

/** `downloads.autoDownloadNew`: new chapters from a library refresh, library series only. */
export function newChaptersToQueue(summary: LibraryRefreshSummary, library: LibraryRepository, enabled: boolean): number[] {
  if (!enabled) return [];
  return summary.updated.filter((u) => library.getSeries(u.mangaId)?.inLibrary).flatMap((u) => u.added);
}

/** `downloads.downloadAhead`: while reading a library series, keep the next N unread queued. */
export function aheadToQueue(library: LibraryRepository, chapter: Chapter, n: number, isQueued: (id: number) => boolean): number[] {
  if (n <= 0 || !library.getSeries(chapter.mangaId)?.inLibrary) return [];
  return nextUnread(library.getChapters(chapter.mangaId), n, chapter.id)
    .map((c) => c.id)
    .filter((id) => !isQueued(id));
}

/**
 * Queue drag-to-reorder: moves `chapterId` by `delta` rows within its series
 * group (as the queue screen groups rows), returning the new global order.
 */
export function moveWithinSeries(queue: readonly { chapterId: number; mangaId: number }[], chapterId: number, delta: number): number[] {
  const order = queue.map((r) => r.chapterId);
  const row = queue.find((r) => r.chapterId === chapterId);
  if (!row || delta === 0) return order;
  const group = queue.filter((r) => r.mangaId === row.mangaId).map((r) => r.chapterId);
  const from = group.indexOf(chapterId);
  const to = Math.max(0, Math.min(group.length - 1, from + delta));
  if (to === from) return order;
  const target = group[to]!;
  const without = order.filter((id) => id !== chapterId);
  const at = without.indexOf(target) + (to > from ? 1 : 0);
  without.splice(at, 0, chapterId);
  return without;
}

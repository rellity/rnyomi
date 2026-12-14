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

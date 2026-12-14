/**
 * Reading progress for one reader instance (RDR-11, RDR-12, RDR-13).
 * Pure domain logic over the LibraryRepository; timers are injectable.
 */
import { readingOrder } from '../library/chapters';
import type { Chapter, LibraryRepository } from '../library/types';

export type DeleteAfterRead = 'off' | 'last' | 'secondLast';

export interface ProgressTrackerOptions {
  library: LibraryRepository;
  incognito: () => boolean;
  deleteAfterRead: () => DeleteAfterRead;
  /** Called with chapter ids whose downloads should be deleted (wired to downloads in M4). */
  onDeleteDownloads?: (chapterIds: number[]) => void;
  /** Called when a chapter opens (download-ahead). */
  onChapterOpened?: (chapter: Chapter) => void;
  now?: () => number;
  debounceMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export class ProgressTracker {
  private chapter: Chapter | null = null;
  private pending: number | null = null;
  private timer: unknown = null;
  private foregroundSince: number | null = null;
  private accumulated = 0;
  private finished = false;
  private readonly now: () => number;
  private readonly debounceMs: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (h: unknown) => void;

  constructor(private readonly o: ProgressTrackerOptions) {
    this.now = o.now ?? Date.now;
    this.debounceMs = o.debounceMs ?? 500;
    this.setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = o.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  get current(): Chapter | null {
    return this.chapter;
  }

  /** RDR-13: starts a chapter (ending the previous one first). */
  begin(chapter: Chapter, pageCount?: number): void {
    if (this.chapter) this.end();
    this.chapter = chapter;
    this.finished = chapter.read;
    this.accumulated = 0;
    this.foregroundSince = this.now();
    this.o.onChapterOpened?.(chapter);
    if (this.o.incognito()) return;
    this.o.library.touchHistory(chapter.id, this.now());
    if (pageCount !== undefined && pageCount !== chapter.pageCount) this.o.library.saveProgress(chapter.id, { pageCount });
  }

  /** RDR-11/12: the current page changed. */
  page(index: number, pageCount: number): void {
    const c = this.chapter;
    if (!c || this.o.incognito()) return;
    if (pageCount > 0 && index >= pageCount - 1) {
      this.cancelTimer();
      this.pending = null;
      if (!this.finished) {
        this.finished = true;
        this.o.library.saveProgress(c.id, { read: true });
      }
      return;
    }
    if (this.finished && c.read) return; // re-reading a read chapter keeps it read without progress
    this.pending = index;
    this.cancelTimer();
    this.timer = this.setTimer(() => this.flush(), this.debounceMs);
  }

  /** Writes any pending page now (onPause, leaving the reader). */
  flush(): void {
    this.cancelTimer();
    const c = this.chapter;
    if (c && this.pending !== null && !this.o.incognito()) this.o.library.saveProgress(c.id, { lastPageRead: this.pending });
    this.pending = null;
  }

  /** App went to background. */
  pause(): void {
    this.flush();
    if (this.foregroundSince !== null) this.accumulated += this.now() - this.foregroundSince;
    this.foregroundSince = null;
  }

  resume(): void {
    if (this.chapter && this.foregroundSince === null) this.foregroundSince = this.now();
  }

  /** Leaves the current chapter: flush, add duration, queue delete-after-read. */
  end(): void {
    const c = this.chapter;
    if (!c) return;
    this.pause();
    if (!this.o.incognito()) this.o.library.addReadDuration(c.id, this.accumulated);
    this.chapter = null;
    if (this.finished && !c.read) this.queueDeletion(c);
  }

  private queueDeletion(c: Chapter): void {
    const mode = this.o.deleteAfterRead();
    if (mode === 'off' || !this.o.onDeleteDownloads) return;
    let target: Chapter | undefined = c;
    if (mode === 'secondLast') {
      const order = readingOrder(this.o.library.getChapters(c.mangaId));
      const i = order.findIndex((x) => x.id === c.id);
      target = i > 0 ? order[i - 1] : undefined;
      if (target && !target.read) target = undefined;
    }
    if (target) this.o.onDeleteDownloads([target.id]);
  }

  private cancelTimer(): void {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }
}

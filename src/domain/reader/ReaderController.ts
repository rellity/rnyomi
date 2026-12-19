/**
 * State for one reader instance (RDR-07..19). The screen renders `getState()`
 * and reports page changes; chapter switching, progress, preloading and the
 * page-image cache live here so they can be tested without a device.
 */
import type { Chapter, ChapterFilter, LibraryRepository, Series } from '../library/types';
import { SourceError, toSourceError } from '../sources/errors';
import type { ReaderMode } from '../settings/registry';
import type { ChapterLoader, PageImage, PageProgress, ReaderPage } from './pages';
import type { ProgressTracker } from './ProgressTracker';
import { adjacentChapter, effectiveMode, keepWindow, preloadOrder, startPage } from './rules';

export interface ReaderSettings {
  defaultMode: () => ReaderMode;
  preloadCount: () => number;
  skipRead: () => boolean;
  skipFiltered: () => boolean;
  defaultFilter: () => ChapterFilter;
}

export interface ReaderControllerOptions {
  library: LibraryRepository;
  loader: ChapterLoader;
  tracker: ProgressTracker;
  settings: ReaderSettings;
}

type Load = { status: 'idle' | 'loading' | 'ready' } | { status: 'error'; error: SourceError };

export interface ReaderState {
  series: Series | null;
  chapter: Chapter | null;
  mode: ReaderMode;
  /** Increments whenever a different chapter's pages are shown (the view resets its pager). */
  generation: number;
  /**
   * Increments when a chapter's pages are (re)loaded. Moving into an adjacent chapter whose pages are
   * already loaded (`adopt`, RDR-15) keeps it, so the webtoon strip stays mounted and in place.
   */
  loadGeneration: number;
  load: Load;
  pages: ReaderPage[];
  /** Current position: -1 = previous-chapter transition, pages.length = next-chapter transition. */
  page: number;
  /** Where the view should start after a chapter (re)load. */
  initialPage: number;
  prev: Chapter | null;
  next: Chapter | null;
  /** RDR-16 background load of the next chapter. */
  nextLoad: Load;
  /** RDR-15: the next chapter's pages once preloaded (its first page is shown past the transition). */
  nextPages: ReaderPage[] | null;
  /** RDR-15: the previous chapter's pages, loaded near the start (its last page is shown before the transition). */
  prevPages: ReaderPage[] | null;
}

const initial: ReaderState = {
  series: null,
  chapter: null,
  mode: 'paged_rtl',
  generation: 0,
  loadGeneration: 0,
  load: { status: 'idle' },
  pages: [],
  page: 0,
  initialPage: 0,
  prev: null,
  next: null,
  nextLoad: { status: 'idle' },
  nextPages: null,
  prevPages: null,
};

/** Preloads downloading at once; the page being shown never waits for them. */
const PRELOAD_CONCURRENCY = 2;

export class ReaderController {
  private state: ReaderState = initial;
  private listeners = new Set<() => void>();
  private abort = new AbortController();
  private pageLists = new Map<number, Promise<ReaderPage[]>>();
  private prevLoading: number | null = null;
  private images = new Map<string, Promise<PageImage>>();
  /** Which chapter and page each cached image belongs to, for releasing (RDR-08). */
  private imageOwner = new Map<string, { chapterId: number | undefined; index: number }>();
  /** Pages waiting to preload, in priority order, and how many are downloading. */
  private queue: { page: ReaderPage; chapterId: number | undefined }[] = [];
  private running = 0;
  private progressByKey = new Map<string, number>();
  private progressListeners = new Set<() => void>();
  private closed = false;

  constructor(private readonly o: ReaderControllerOptions) {}

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getState = (): ReaderState => this.state;

  private set(patch: Partial<ReaderState>): void {
    if (this.closed) return;
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  private chapters(): Chapter[] {
    return this.state.series ? this.o.library.getChapters(this.state.series.id) : [];
  }

  private neighbours(chapter: Chapter) {
    const series = this.state.series!;
    const opts = {
      skipRead: this.o.settings.skipRead(),
      skipFiltered: this.o.settings.skipFiltered(),
      filter: series.chapterFilter ?? this.o.settings.defaultFilter(),
    };
    const list = this.chapters();
    return { prev: adjacentChapter(list, chapter.id, -1, opts), next: adjacentChapter(list, chapter.id, 1, opts) };
  }

  /** RDR-18: open with (mangaId, chapterId). */
  async open(mangaId: number, chapterId: number, at: 'resume' | 'first' | 'last' | number = 'resume'): Promise<void> {
    const series = this.o.library.getSeries(mangaId);
    const chapter = this.o.library.getChapter(chapterId);
    if (!series || !chapter || chapter.mangaId !== mangaId) {
      this.set({ load: { status: 'error', error: new SourceError('NOT_FOUND', `chapter ${chapterId}`) } });
      return;
    }
    this.set({ series, mode: effectiveMode(series.readerMode, this.o.settings.defaultMode()) });
    await this.show(chapter, at);
  }

  private async show(chapter: Chapter, at: 'resume' | 'first' | 'last' | number): Promise<void> {
    this.o.tracker.end(); // RDR-12 deletion happens only once the user has moved on
    const { prev, next } = this.neighbours(chapter);
    this.set({
      chapter,
      prev,
      next,
      pages: [],
      load: { status: 'loading' },
      nextLoad: { status: 'idle' },
      nextPages: null,
      prevPages: null,
      generation: this.state.generation + 1,
    });
    try {
      const pages = await this.pageList(chapter);
      if (this.state.chapter?.id !== chapter.id) return;
      const first =
        at === 'resume' ? startPage(chapter, pages.length) : at === 'first' ? 0 : at === 'last' ? pages.length - 1 : Math.min(Math.max(0, at), pages.length - 1);
      this.o.tracker.begin(chapter, pages.length);
      this.set({
        pages,
        load: { status: 'ready' },
        page: first,
        initialPage: first,
        generation: this.state.generation + 1,
        loadGeneration: this.state.loadGeneration + 1,
      });
      this.afterPageChange();
    } catch (e) {
      this.pageLists.delete(chapter.id);
      if (this.state.chapter?.id === chapter.id) this.set({ load: { status: 'error', error: toSourceError(e) } });
    }
  }

  private pageList(chapter: Chapter): Promise<ReaderPage[]> {
    let p = this.pageLists.get(chapter.id);
    if (!p) {
      p = this.o.loader.pages(this.state.series!, chapter, this.abort.signal);
      this.pageLists.set(chapter.id, p);
    }
    return p;
  }

  retry(): void {
    if (this.state.chapter) void this.show(this.state.chapter, 'resume');
  }

  /** The view reports the current position (see ReaderState.page). */
  setPage(page: number): void {
    if (page === this.state.page || this.state.load.status !== 'ready') return;
    this.set({ page });
    this.afterPageChange();
  }

  private afterPageChange(): void {
    const { page, pages, chapter } = this.state;
    if (!chapter) return;
    if (page >= 0 && page < pages.length) this.o.tracker.page(page, pages.length);
    const n = this.o.settings.preloadCount();
    const at = Math.max(0, Math.min(page, pages.length - 1));
    const [current, ...ahead] = preloadOrder(at, pages.length, n);
    this.release(chapter.id, at, n);
    if (current !== undefined) void this.image(pages[current]!).catch(() => {});
    // RDR-08: the next `n` unseen pages download now (two at a time), so each turn reveals a loaded page.
    const nextId = this.state.next?.id;
    this.queue = [...ahead.map((i) => ({ page: pages[i]!, chapterId: chapter.id })), ...this.queue.filter((q) => q.chapterId === nextId)];
    this.pump();
    if (page >= pages.length - 1 - n) this.preloadNext();
    if (page <= n) this.preloadPrev();
  }

  private pump(): void {
    while (this.running < PRELOAD_CONCURRENCY && this.queue.length && !this.closed) {
      const { page, chapterId } = this.queue.shift()!;
      this.running++;
      void this.image(page, chapterId)
        .catch(() => {})
        .finally(() => {
          this.running--;
          this.pump();
        });
    }
  }

  /** Forget images far from the current page and of chapters no longer adjacent (their files may be evicted). */
  private release(chapterId: number, at: number, preload: number): void {
    const { from, to } = keepWindow(at, preload);
    const nextId = this.state.next?.id;
    const prevId = this.state.prev?.id;
    for (const [key, owner] of this.imageOwner) {
      const keep =
        owner.chapterId === chapterId
          ? owner.index >= from && owner.index <= to
          : (owner.chapterId === nextId && owner.index < preload + 1) || owner.chapterId === prevId; // only its last page is loaded
      if (keep) continue;
      this.images.delete(key);
      this.imageOwner.delete(key);
      this.progressByKey.delete(key);
    }
  }

  /** RDR-16: resolve the next chapter's page list and first images in the background. */
  private preloadNext(): void {
    const next = this.state.next;
    if (!next || this.state.nextLoad.status === 'loading' || this.state.nextLoad.status === 'ready') return;
    this.set({ nextLoad: { status: 'loading' } });
    const forChapter = this.state.chapter?.id;
    this.pageList(next).then(
      (pages) => {
        if (this.state.chapter?.id !== forChapter) return;
        this.set({ nextLoad: { status: 'ready' }, nextPages: pages });
        this.queue.push(...pages.slice(0, this.o.settings.preloadCount()).map((p) => ({ page: p, chapterId: next.id })));
        this.pump();
      },
      (e: unknown) => {
        this.pageLists.delete(next.id);
        if (this.state.chapter?.id === forChapter) this.set({ nextLoad: { status: 'error', error: toSourceError(e) } });
      },
    );
  }

  /** RDR-15: near the start, resolve the previous chapter's pages and its last image, for going back. */
  private preloadPrev(): void {
    const prev = this.state.prev;
    if (!prev || this.state.prevPages || this.prevLoading === prev.id) return;
    this.prevLoading = prev.id;
    const forChapter = this.state.chapter?.id;
    this.pageList(prev)
      .then(
        (pages) => {
          if (this.state.chapter?.id !== forChapter) return;
          this.set({ prevPages: pages });
          const last = pages[pages.length - 1];
          if (last) {
            this.queue.push({ page: last, chapterId: prev.id });
            this.pump();
          }
        },
        () => this.pageLists.delete(prev.id), // it loads (with its own error) when opened
      )
      .finally(() => {
        if (this.prevLoading === prev.id) this.prevLoading = null;
      });
  }

  retryNext(): void {
    this.set({ nextLoad: { status: 'idle' } });
    this.preloadNext();
  }

  /** RDR-15: switch to the adjacent chapter in place. */
  async goChapter(dir: 1 | -1): Promise<boolean> {
    const target = dir === 1 ? this.state.next : this.state.prev;
    if (!target) return false;
    const fresh = this.o.library.getChapter(target.id) ?? target;
    await this.show(fresh, dir === 1 ? 'first' : 'last');
    return true;
  }

  /**
   * RDR-15: continue into the adjacent chapter whose pages are already loaded, at `page` (default: its
   * first page going forward, its last going back). Nothing reloads: the chapter just left becomes the
   * neighbour on the other side, with its pages. False when the neighbour's pages aren't loaded yet.
   */
  adopt(dir: 1 | -1, page?: number): boolean {
    const { chapter: from, pages: fromPages, load } = this.state;
    const target = dir === 1 ? this.state.next : this.state.prev;
    const pages = dir === 1 ? this.state.nextPages : this.state.prevPages;
    if (!from || !target || !pages?.length || load.status !== 'ready') return false;
    this.o.tracker.end();
    const chapter = this.o.library.getChapter(target.id) ?? target;
    const { prev, next } = this.neighbours(chapter);
    const at = Math.min(Math.max(0, page ?? (dir === 1 ? 0 : pages.length - 1)), pages.length - 1);
    const back = dir === -1 && next?.id === from.id;
    this.o.tracker.begin(chapter, pages.length);
    this.set({
      chapter,
      prev,
      next,
      pages,
      page: at,
      initialPage: at,
      nextLoad: back ? { status: 'ready' } : { status: 'idle' },
      nextPages: back ? fromPages : null,
      prevPages: dir === 1 && prev?.id === from.id ? fromPages : null,
      generation: this.state.generation + 1,
    });
    this.afterPageChange();
    return true;
  }

  /** Page image, cached per page for this reader instance; failures are not cached (RDR-09 retry). */
  image(page: ReaderPage, chapterId = this.state.chapter?.id): Promise<PageImage> {
    const sourceId = this.state.series?.sourceId ?? '';
    const key = this.imageKey(page);
    let p = this.images.get(key);
    if (!p) {
      p = this.o.loader.image(sourceId, page, this.abort.signal, (f) => this.setProgress(key, f));
      this.images.set(key, p);
      this.imageOwner.set(key, { chapterId, index: page.index });
      // Loaded pages read as complete (the reader's page bar shows them as loaded).
      p.then(
        () => this.images.get(key) === p && this.setProgress(key, 1),
        () => undefined,
      );
      p.catch(() => {
        this.images.delete(key);
        this.imageOwner.delete(key);
        this.setProgress(key, null);
      });
    }
    return p;
  }

  /** Download progress of pages (1 once loaded), for the loading view and the page bar. */
  readonly progress: PageProgress = {
    get: (page) => this.progressByKey.get(this.imageKey(page)) ?? null,
    subscribe: (l) => {
      this.progressListeners.add(l);
      return () => this.progressListeners.delete(l);
    },
  };

  private imageKey(page: ReaderPage): string {
    const sourceId = this.state.series?.sourceId ?? '';
    return page.kind === 'local' ? `local:${page.key}` : `${sourceId}:${page.info.imageUrl ?? page.info.pageUrl ?? ''}:${page.index}`;
  }

  private setProgress(key: string, f: number | null): void {
    if (f === null) this.progressByKey.delete(key);
    else this.progressByKey.set(key, Math.max(0, Math.min(1, f)));
    this.progressListeners.forEach((l) => l());
  }

  /** RDR-01: save the per-series mode (null = reset to default). */
  setMode(mode: ReaderMode | null): void {
    const s = this.state.series;
    if (!s) return;
    this.o.library.setReaderMode(s.id, mode);
    // RDR-02: the pager remounts for the new mode at the current page.
    this.set({ mode: mode ?? this.o.settings.defaultMode(), series: { ...s, readerMode: mode }, initialPage: this.state.page });
  }

  /** RDR-21: save this series' page stitching; the view regroups at the current page. */
  setStitch(stitch: { pages: number; offset: number }): void {
    const s = this.state.series;
    if (!s) return;
    this.o.library.setStitch(s.id, stitch);
    const saved = this.o.library.getSeries(s.id);
    this.set({ series: { ...s, stitchPages: saved?.stitchPages ?? stitch.pages, stitchOffset: saved?.stitchOffset ?? stitch.offset } });
  }

  setBookmark(bookmark: boolean): void {
    const c = this.state.chapter;
    if (!c) return;
    this.o.library.setBookmark([c.id], bookmark);
    this.set({ chapter: { ...c, bookmark } });
  }

  pause(): void {
    this.o.tracker.pause();
  }

  resume(): void {
    this.o.tracker.resume();
  }

  /** Leaving the reader: write progress (RDR-11) and stop work. */
  close(): void {
    this.o.tracker.end();
    this.abort.abort();
    this.queue = [];
    this.closed = true;
    this.listeners.clear();
    this.progressListeners.clear();
  }
}

/**
 * The download queue engine (docs/spec/05-features/downloads.md).
 * Pure domain logic over ports; the app runs it on the JS thread while the
 * app process is alive (see docs/STATUS.md for the foreground-service gap).
 */
import { chapterImages, isArchive, TILES_FILE, type Tiles } from '../files/chapterImages';
import { baseName, joinPath, type FileSystem } from '../files/FileSystem';
import { zipStored } from '../files/zip';
import type { Chapter, LibraryRepository, Series } from '../library/types';
import type { LocalChapterPages } from '../reader/pages';
import { SourceError, isRetryable, toSourceError } from '../sources/errors';
import type { SourceGateway } from '../sources/SourceGateway';
import type { PageInfo } from '../sources/types';
import { writeComicInfo } from './comicInfo';
import { chapterDirName, EXT_BY_MIME, pageFileName, sanitizeSegment } from './paths';
import type { DownloaderStatus, DownloadRepository, DownloadRow, PageFetcher } from './types';

export const MIN_FREE_BYTES = 100 * 1024 * 1024;
export const COMPLETE_MARKER = '.complete';
const BACKOFF_MS = [1000, 4000, 10_000];

export interface DownloaderSettings {
  concurrentSources: () => number;
  pagesPerChapter: () => number;
  saveAsCbz: () => boolean;
  writeComicInfo: () => boolean;
  keepBookmarked: () => boolean;
  wifiOnly: () => boolean;
}

export interface DownloaderOptions {
  repo: DownloadRepository;
  library: LibraryRepository;
  sources: SourceGateway;
  fetcher: PageFetcher;
  fs: FileSystem;
  /** `<root>/rnyomi/downloads` */
  root: () => string;
  settings: DownloaderSettings;
  network?: () => { connected: boolean; metered: boolean };
  /**
   * PLG-24: rewrites a tiled page in place as the descrambled image. Returns
   * false when it cannot (no native support), and the page is then kept
   * scrambled with a tiles.json entry the reader applies.
   */
  descramble?: (fileUri: string, tiles: { cols: number; rows: number; order: number[] }) => Promise<boolean>;
  sleep?: (ms: number) => Promise<void>;
  /** Re-checks a waiting queue (network / Wi-Fi) after this delay. DL-07: ≤ 10 s. */
  recheckMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
}

class Abort extends Error {
  constructor(readonly reason: 'cancel' | 'pause' | 'network') {
    super(reason);
  }
}

export class Downloader implements LocalChapterPages {
  private status: DownloaderStatus = { running: false, paused: false, waiting: null, active: [], lastError: null };
  private listeners = new Set<() => void>();
  private active = new Map<number, { sourceId: string; ctrl: AbortController; reason?: 'cancel' | 'pause' | 'network' }>();
  private timer: unknown = null;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly o: DownloaderOptions) {
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  getStatus = (): DownloaderStatus => this.status;
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  private set(patch: Partial<DownloaderStatus>): void {
    this.status = { ...this.status, ...patch, active: [...this.active.keys()] };
    this.listeners.forEach((l) => l());
  }

  // ---- paths (DAT-09) ----------------------------------------------------------

  private sourceName(sourceId: string): string {
    return sanitizeSegment(this.o.sources.info(sourceId)?.name ?? sourceId);
  }

  seriesDir(series: Pick<Series, 'sourceId' | 'title'>): string {
    return joinPath(this.o.root(), this.sourceName(series.sourceId), sanitizeSegment(series.title));
  }

  /** Stable per chapter: `_<id>` is appended when another chapter of the series has the same name. */
  chapterDir(series: Series, chapter: Chapter, siblings?: Chapter[]): string {
    const base = chapterDirName(chapter);
    const all = siblings ?? this.o.library.getChapters(series.id);
    const clash = all.some((c) => c.id !== chapter.id && chapterDirName(c).toLowerCase() === base.toLowerCase());
    return joinPath(this.seriesDir(series), clash ? `${base}_${chapter.id}` : base);
  }

  // ---- queue control -------------------------------------------------------------

  enqueue(chapterIds: number[]): number[] {
    const ids = this.o.repo.enqueue(chapterIds);
    if (ids.length) this.pump();
    return ids;
  }

  /** Starts the queue. Rows left `downloading` by a killed process go back to `queued` (NFR-10). */
  start(): void {
    for (const r of this.o.repo.queue()) if (r.state === 'downloading' && !this.active.has(r.chapterId)) this.o.repo.setState(r.chapterId, 'queued');
    this.pump();
  }

  pause(): void {
    this.set({ paused: true });
    for (const a of this.active.values()) {
      a.reason = 'pause';
      a.ctrl.abort();
    }
  }

  resume(): void {
    this.set({ paused: false, waiting: null });
    this.pump();
  }

  /**
   * DL-07: call when connectivity changes. Losing the network (or Wi-Fi with
   * `wifiOnly`) stops active chapters, which go back to `queued`; regaining it
   * resumes the queue at once instead of waiting for the next recheck.
   */
  networkChanged(): void {
    const net = this.o.network?.() ?? { connected: true, metered: false };
    if (!net.connected || (this.o.settings.wifiOnly() && net.metered)) {
      for (const a of this.active.values()) {
        a.reason = 'network';
        a.ctrl.abort();
      }
    }
    this.pump();
  }

  /** DL-08: deletes temp files and the row. `done` rows are not cancellable here. */
  async cancel(chapterIds: number[]): Promise<void> {
    for (const id of chapterIds) {
      const row = this.o.repo.get(id);
      if (!row || row.state === 'done') continue;
      const a = this.active.get(id);
      if (a) {
        a.reason = 'cancel';
        a.ctrl.abort();
      } else {
        await this.removeTemp(id);
        this.o.repo.remove([id]);
      }
    }
  }

  retryFailed(): void {
    this.enqueue(this.o.repo.queue().filter((r) => r.state === 'error').map((r) => r.chapterId));
  }

  async clearQueue(): Promise<void> {
    await this.cancel(this.o.repo.queue().map((r) => r.chapterId));
  }

  /**
   * Deletes downloaded files and rows. `auto` (delete-after-read, DL-09) skips
   * bookmarked chapters when `downloads.keepBookmarked` is on.
   */
  async deleteDownloads(chapterIds: number[], opts: { auto?: boolean } = {}): Promise<void> {
    const removed: number[] = [];
    for (const id of chapterIds) {
      const row = this.o.repo.get(id);
      if (!row || row.state !== 'done') continue;
      if (opts.auto && this.o.settings.keepBookmarked() && this.o.library.getChapter(id)?.bookmark) continue;
      if (row.path) await this.o.fs.remove(row.path);
      removed.push(id);
    }
    this.o.repo.remove(removed);
  }

  private async removeTemp(chapterId: number): Promise<void> {
    const c = this.o.library.getChapter(chapterId);
    const s = c && this.o.library.getSeries(c.mangaId);
    if (c && s) await this.o.fs.remove(`${this.chapterDir(s, c)}_tmp`);
  }

  // ---- scheduler (DL-03) -----------------------------------------------------------

  private pump(): void {
    if (this.status.paused) return;
    if (this.timer !== null) {
      (this.o.clearTimer ?? clearTimeout)(this.timer as ReturnType<typeof setTimeout>);
      this.timer = null;
    }
    const net = this.o.network?.() ?? { connected: true, metered: false };
    const queued = this.o.repo.queue().filter((r) => r.state === 'queued');
    if (queued.length && (!net.connected || (this.o.settings.wifiOnly() && net.metered))) {
      this.set({ waiting: !net.connected ? 'network' : 'wifi', running: this.active.size > 0 });
      this.recheckLater();
      return;
    }
    const busy = new Set([...this.active.values()].map((a) => a.sourceId));
    for (const row of queued) {
      if (this.active.size >= this.o.settings.concurrentSources() && !busy.has(row.sourceId)) break;
      if (busy.has(row.sourceId) || this.active.has(row.chapterId)) continue;
      if (busy.size >= this.o.settings.concurrentSources()) break;
      busy.add(row.sourceId);
      const ctrl = new AbortController();
      this.active.set(row.chapterId, { sourceId: row.sourceId, ctrl });
      void this.run(row, ctrl).finally(() => {
        this.active.delete(row.chapterId);
        this.set({});
        this.pump();
      });
    }
    this.set({ running: this.active.size > 0, waiting: this.status.waiting === 'storage' ? 'storage' : null });
  }

  private recheckLater(): void {
    const set = this.o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
    this.timer = set(() => {
      this.timer = null;
      this.pump();
    }, this.o.recheckMs ?? 5000);
  }

  /** Waits until the queue is idle (tests and shutdown). */
  async idle(): Promise<void> {
    while (this.active.size) await new Promise((r) => setTimeout(r, 1));
  }

  // ---- per-chapter algorithm (DL-04/05/06) ------------------------------------------

  private async run(row: DownloadRow, ctrl: AbortController): Promise<void> {
    const chapter = this.o.library.getChapter(row.chapterId);
    const series = chapter && this.o.library.getSeries(chapter.mangaId);
    if (!chapter || !series) {
      this.o.repo.remove([row.chapterId]);
      return;
    }
    const dir = this.chapterDir(series, chapter);
    const tmp = `${dir}_tmp`;
    try {
      const free = await this.o.fs.freeBytes(this.o.root());
      if (free !== null && free < MIN_FREE_BYTES) {
        this.o.repo.setState(row.chapterId, 'queued', { error: 'STORAGE_FULL' });
        this.set({ paused: true, waiting: 'storage', lastError: new SourceError('STORAGE_FULL') });
        return;
      }
      this.o.repo.setState(row.chapterId, 'downloading', { error: null });
      const signal = ctrl.signal;
      const pages = await this.withRetry(() => this.o.sources.get(series.sourceId).getPages({ url: chapter.url }, { signal }), signal);
      if (!pages.length) throw new SourceError('PARSE', 'no pages');
      const total = pages.length;
      await this.o.fs.mkdirp(tmp);
      const have = new Map((await this.o.fs.list(tmp)).filter((f) => !f.isDirectory).map((f) => [f.name.replace(/\.[^.]+$/, ''), f]));
      const tiles: Tiles = (await this.o.fs.exists(joinPath(tmp, TILES_FILE))) ? JSON.parse(await this.o.fs.readText(joinPath(tmp, TILES_FILE))) : {};
      let done = pages.filter((_p, i) => have.has(pageFileName(i, total, 'x').replace(/\.x$/, ''))).length;
      this.o.repo.setProgress(row.chapterId, done, total);

      const todo = pages.map((p, i) => ({ p, i })).filter(({ i }) => !have.has(pageFileName(i, total, 'x').replace(/\.x$/, '')));
      let next = 0;
      let firstError: SourceError | null = null;
      // Pages download in parallel; tiles.json writes are chained so they never overlap on the same file.
      let tilesWrite: Promise<void> = Promise.resolve();
      const worker = async () => {
        while (next < todo.length && !firstError) {
          const { p, i } = todo[next++]!;
          try {
            const r = await this.withRetry(() => this.fetchPage(series.sourceId, p, signal), signal);
            const name = pageFileName(i, total, EXT_BY_MIME[r.mime] ?? 'img');
            await this.o.fs.writeBytes(joinPath(tmp, name), r.bytes);
            const plain = r.tiles && this.o.descramble ? await this.o.descramble(this.o.fs.uri(joinPath(tmp, name)), r.tiles).catch(() => false) : false;
            if (r.tiles && !plain) {
              tiles[name] = r.tiles;
              tilesWrite = tilesWrite.catch(() => undefined).then(() => this.o.fs.writeText(joinPath(tmp, TILES_FILE), JSON.stringify(tiles)));
              await tilesWrite;
            }
            done++;
            this.o.repo.setProgress(row.chapterId, done, total);
          } catch (e) {
            if (e instanceof Abort) throw e;
            firstError ??= toSourceError(e);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(this.o.settings.pagesPerChapter(), Math.max(1, todo.length)) }, worker));
      if (signal.aborted) throw new Abort(this.active.get(row.chapterId)?.reason ?? 'pause');
      if (firstError) throw firstError;

      // DL-05: every page in the list must be on disk.
      const files = (await this.o.fs.list(tmp)).filter((f) => !f.isDirectory && f.name !== TILES_FILE);
      if (files.length < total) throw new SourceError('PARSE', 'missing pages');

      if (this.o.settings.writeComicInfo()) {
        await this.o.fs.writeText(
          joinPath(tmp, 'ComicInfo.xml'),
          writeComicInfo({
            series: series.title,
            title: chapter.name,
            number: chapter.number >= 0 ? String(chapter.number) : undefined,
            writer: series.author ?? undefined,
            penciller: series.artist ?? undefined,
            genre: series.genres.join(', ') || undefined,
            summary: series.description ?? undefined,
          }),
        );
      }
      const { path, bytes } = await this.finalize(tmp, dir);
      this.o.repo.markDone(row.chapterId, path, bytes);
    } catch (e) {
      const reason = ctrl.signal.aborted ? (this.active.get(row.chapterId)?.reason ?? 'pause') : e instanceof Abort ? e.reason : null;
      if (reason === 'cancel') {
        await this.o.fs.remove(tmp);
        this.o.repo.remove([row.chapterId]);
      } else if (reason === 'pause' || reason === 'network') {
        this.o.repo.setState(row.chapterId, 'queued'); // DL-07: back to queued, not failed
      } else {
        const err = toSourceError(e);
        const net = this.o.network?.();
        if (net && !net.connected && (err.code === 'NETWORK' || err.code === 'TIMEOUT')) {
          this.o.repo.setState(row.chapterId, 'queued');
        } else {
          this.o.repo.setState(row.chapterId, 'error', { error: err.code });
          this.set({ lastError: err });
        }
      }
    }
  }

  private async fetchPage(sourceId: string, p: PageInfo, signal: AbortSignal) {
    return this.o.fetcher.fetch(sourceId, p, signal);
  }

  /** DL-04 step 4: up to 3 retries with 1 s / 4 s / 10 s backoff on retryable errors. */
  private async withRetry<T>(fn: () => Promise<T>, signal: AbortSignal): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      if (signal.aborted) throw new Abort('pause');
      try {
        return await fn();
      } catch (e) {
        if (signal.aborted) throw new Abort('pause');
        const err = toSourceError(e);
        const retryable = isRetryable(err) || (err.code === 'PARSE' && /image/i.test(err.detail ?? ''));
        if (!retryable || attempt >= BACKOFF_MS.length) throw err;
        await this.sleep(BACKOFF_MS[attempt]!);
      }
    }
  }

  private async finalize(tmp: string, dir: string): Promise<{ path: string; bytes: number }> {
    const files = (await this.o.fs.list(tmp)).filter((f) => !f.isDirectory);
    const bytes = files.reduce((n, f) => n + f.size, 0);
    if (this.o.settings.saveAsCbz()) {
      const entries = [];
      for (const f of files) entries.push({ name: f.name, data: await this.o.fs.readBytes(f.path) });
      const zip = zipStored(entries);
      const cbz = `${dir}.cbz`;
      await this.o.fs.remove(`${cbz}.tmp`);
      await this.o.fs.writeBytes(`${cbz}.tmp`, zip);
      await this.o.fs.remove(cbz);
      await this.o.fs.move(`${cbz}.tmp`, cbz);
      await this.o.fs.remove(tmp);
      return { path: cbz, bytes: zip.length };
    }
    await this.o.fs.remove(dir);
    await this.o.fs.move(tmp, dir);
    await this.o.fs.writeText(joinPath(dir, COMPLETE_MARKER), '');
    return { path: dir, bytes };
  }

  // ---- reading (RDR-07) and reconciliation (DAT-05) ----------------------------------

  async pages(_series: Series, chapter: Chapter) {
    const row = this.o.repo.get(chapter.id);
    if (!row || row.state !== 'done' || !row.path) return null;
    if (!(await this.o.fs.exists(row.path))) return null;
    const pages = await chapterImages(this.o.fs, row.path);
    return pages.length ? pages : null;
  }

  /** DAT-05: drop `done` rows whose files are gone; adopt complete chapters found on disk. */
  async reconcile(): Promise<{ removed: number; adopted: number }> {
    const gone: number[] = [];
    for (const r of this.o.repo.done()) if (!r.path || !(await this.o.fs.exists(r.path))) gone.push(r.chapterId);
    this.o.repo.remove(gone);

    let adopted = 0;
    const root = this.o.root();
    if (!(await this.o.fs.exists(root))) return { removed: gone.length, adopted };
    const sourceDirs = new Map((await this.o.fs.list(root)).filter((d) => d.isDirectory).map((d) => [d.name.toLowerCase(), d.path]));
    for (const entry of this.o.sources.list()) {
      const sdir = sourceDirs.get(this.sourceName(entry.id).toLowerCase());
      if (!sdir) continue;
      const seriesDirs = new Map((await this.o.fs.list(sdir)).filter((d) => d.isDirectory).map((d) => [d.name.toLowerCase(), d.path]));
      for (const s of this.o.library.listSeries(entry.id)) {
        if (!seriesDirs.has(sanitizeSegment(s.title).toLowerCase())) continue;
        const series = this.o.library.getSeries(s.id)!;
        const chapters = this.o.library.getChapters(s.id);
        for (const c of chapters) {
          if (c.downloaded || this.o.repo.get(c.id)) continue;
          const dir = this.chapterDir(series, c, chapters);
          const cbz = `${dir}.cbz`;
          if ((await this.o.fs.exists(joinPath(dir, COMPLETE_MARKER))) && (await chapterImages(this.o.fs, dir)).length) {
            this.o.repo.insertDone(c.id, dir, 0);
            adopted++;
          } else if ((await this.o.fs.exists(cbz)) && isArchive(cbz)) {
            const stat = await this.o.fs.stat(cbz);
            this.o.repo.insertDone(c.id, cbz, stat?.size ?? 0);
            adopted++;
          }
        }
      }
    }
    return { removed: gone.length, adopted };
  }

  /** Paths a series' downloads would live under (for display). */
  describe(path: string): string {
    return baseName(path);
  }
}

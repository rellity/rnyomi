/**
 * Fetching series data from sources into the library (DET-03, DET-06, LIB-08).
 * Pure domain logic over the LibraryRepository and SourceGateway ports.
 */
import { SourceError, toSourceError } from '../sources/errors';
import type { SourceGateway } from '../sources/SourceGateway';
import type { MangaRef } from '../sources/types';
import type { LibraryRepository, Series, SyncResult } from './types';

export interface RefreshProgress {
  done: number;
  total: number;
  current: string | null;
}

export interface LibraryRefreshSummary {
  refreshed: number;
  newChapters: number;
  /** Series that got new chapters, with their new chapter ids (for auto-download). */
  updated: { mangaId: number; title: string; added: number[] }[];
  failures: { mangaId: number; title: string; error: SourceError }[];
  skipped: number;
  cancelled: boolean;
}

export interface SeriesServiceOptions {
  library: LibraryRepository;
  sources: SourceGateway;
  now?: () => number;
  /** DAT-10: copies the cover to persistent storage when a series joins the library. */
  covers?: { persist(mangaId: number): Promise<void> };
  /** Max concurrent series refreshes (ARC-03). */
  concurrency?: number;
}

export class SeriesService {
  private readonly now: () => number;
  constructor(private readonly o: SeriesServiceOptions) {
    this.now = o.now ?? Date.now;
  }

  /** Upserts a catalogue item and returns its id (DAT-03). */
  open(sourceId: string, ref: MangaRef): number {
    return this.o.library.upsertFromRef(sourceId, ref);
  }

  /** Fetches details and chapters for one series. Data is written only on success. */
  async refresh(mangaId: number, signal?: AbortSignal): Promise<SyncResult> {
    const series = this.o.library.getSeries(mangaId);
    if (!series) throw new SourceError('NOT_FOUND', `series ${mangaId}`);
    const source = this.o.sources.get(series.sourceId);
    const key = { url: series.url };
    const [details, chapters] = await Promise.all([
      source.getMangaDetails(key, { signal }),
      source.getChapters(key, { signal }),
    ]);
    if (signal?.aborted) throw new SourceError('CANCELLED');
    this.o.library.applyDetails(mangaId, details);
    return this.o.library.syncChapters(mangaId, chapters);
  }

  /** DET-03: whether opening this series should fetch automatically. */
  needsAutoRefresh(series: Series, chapterCount: number, fromLibrary: boolean, autoRefreshHours: number): boolean {
    if (series.detailsFetchedAt === 0 || chapterCount === 0) return true;
    if (!fromLibrary || autoRefreshHours <= 0) return false;
    return this.now() - series.lastRefreshedAt > autoRefreshHours * 3_600_000;
  }

  /** DET-06: adds to the library; refreshes if details were never fetched. Returns a duplicate-title hint. */
  async addToLibrary(mangaId: number): Promise<{ duplicate: { title: string; sourceName: string } | null }> {
    this.o.library.setInLibrary([mangaId], true);
    const duplicate = this.o.library.sameTitleElsewhere(mangaId);
    const s = this.o.library.getSeries(mangaId);
    if (s && s.detailsFetchedAt === 0) {
      void this.refresh(mangaId)
        .catch(() => undefined)
        .then(() => this.o.covers?.persist(mangaId))
        .catch(() => undefined);
    } else {
      void this.o.covers?.persist(mangaId).catch(() => undefined);
    }
    return { duplicate };
  }

  /**
   * LIB-13: moves (or with `replace` false, copies) a series to another source.
   * The target's details and chapters are fetched first; if that fails nothing
   * changes. Then the reading state carries over (copyState), the target joins
   * the library, and with `replace` the original leaves it. Returns the target id.
   */
  async migrate(
    fromId: number,
    target: { sourceId: string; ref: MangaRef },
    opts: { replace: boolean; chapters: boolean; settings: boolean; signal?: AbortSignal },
  ): Promise<number> {
    const from = this.o.library.getSeries(fromId);
    if (!from) throw new SourceError('NOT_FOUND', `series ${fromId}`);
    const toId = this.open(target.sourceId, target.ref);
    if (toId === fromId) return fromId;
    await this.refresh(toId, opts.signal);
    if (opts.signal?.aborted) throw new SourceError('CANCELLED');
    this.o.library.copyState(fromId, toId, { chapters: opts.chapters, settings: opts.settings });
    await this.addToLibrary(toId);
    if (opts.replace) this.o.library.setInLibrary([fromId], false);
    return toId;
  }

  /**
   * LIB-08: refreshes library series whose source can run. Completed series are
   * skipped when `skipCompleted`. Failures are collected, not thrown.
   */
  async refreshLibrary(
    opts: { skipCompleted: boolean; signal?: AbortSignal; onProgress?: (p: RefreshProgress) => void; ids?: number[] },
  ): Promise<LibraryRefreshSummary> {
    const all = this.o.library.library({
      sort: { by: 'title', desc: false },
      filter: { downloaded: 'ignore', unread: 'ignore', started: 'ignore', bookmarked: 'ignore', completed: 'ignore' },
      sources: [],
      search: '',
    });
    const chosen = opts.ids ? all.filter((i) => opts.ids!.includes(i.id)) : all;
    const eligible = chosen.filter((i) => {
      const src = this.o.sources.info(i.sourceId);
      if (!src?.available) return false;
      return !(opts.skipCompleted && i.status === 'completed');
    });
    const summary: LibraryRefreshSummary = {
      refreshed: 0,
      newChapters: 0,
      updated: [],
      failures: [],
      skipped: chosen.length - eligible.length,
      cancelled: false,
    };
    let done = 0;
    let next = 0;
    opts.onProgress?.({ done, total: eligible.length, current: null });
    const worker = async () => {
      while (next < eligible.length && !opts.signal?.aborted) {
        const item = eligible[next++]!;
        opts.onProgress?.({ done, total: eligible.length, current: item.title });
        try {
          const r = await this.refresh(item.id, opts.signal);
          summary.refreshed++;
          if (r.added.length) {
            summary.newChapters += r.added.length;
            summary.updated.push({ mangaId: item.id, title: item.title, added: r.added });
          }
        } catch (e) {
          const err = toSourceError(e);
          if (err.code !== 'CANCELLED') summary.failures.push({ mangaId: item.id, title: item.title, error: err });
        }
        done++;
        opts.onProgress?.({ done, total: eligible.length, current: null });
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, this.o.concurrency ?? 3) }, worker));
    summary.cancelled = !!opts.signal?.aborted;
    return summary;
  }
}

/** Download queue model (docs/spec/05-features/downloads.md). */
import type { SourceError } from '../sources/errors';

export type DownloadState = 'queued' | 'downloading' | 'done' | 'error' | 'paused';

export interface DownloadRow {
  chapterId: number;
  mangaId: number;
  sourceId: string;
  seriesTitle: string;
  chapterName: string;
  chapterNumber: number;
  uploadDate: number;
  state: DownloadState;
  position: number;
  pagesDone: number;
  pagesTotal: number;
  error: string | null;
  path: string | null;
  bytes: number;
}

/** Persistence port for the `download` table. */
export interface DownloadRepository {
  /** DL-01: queued/downloading/done → no-op; error → queued; otherwise insert at the end. Returns ids actually queued. */
  enqueue(chapterIds: number[]): number[];
  get(chapterId: number): DownloadRow | null;
  /** Rows not `done`, in position order. */
  queue(): DownloadRow[];
  done(): DownloadRow[];
  setState(chapterId: number, state: DownloadState, extra?: { error?: string | null; pagesTotal?: number }): void;
  setProgress(chapterId: number, pagesDone: number, pagesTotal: number): void;
  markDone(chapterId: number, path: string, bytes: number): void;
  /** Inserts a `done` row found on disk (DAT-05). */
  insertDone(chapterId: number, path: string, bytes: number): void;
  remove(chapterIds: number[]): void;
  /** Moves rows to the top or bottom of the queue, keeping their relative order. */
  move(chapterIds: number[], where: 'top' | 'bottom'): void;
  /** Reorders the whole queue to the given chapter order. */
  reorder(chapterIds: number[]): void;
  subscribe(listener: () => void): () => void;
}

/** Fetches one page's final bytes (resolve, request, transform). Implemented in data/. */
export interface PageFetcher {
  fetch(sourceId: string, page: import('../sources/types').PageInfo, signal?: AbortSignal): Promise<{ bytes: Uint8Array; mime: string; tiles?: { cols: number; rows: number; order: number[] } }>;
}

export interface DownloaderStatus {
  running: boolean;
  paused: boolean;
  /** Why the queue is waiting, if it is. */
  waiting: null | 'storage' | 'network' | 'wifi';
  active: number[];
  lastError: SourceError | null;
}

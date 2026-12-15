/** Stored series and chapters as features see them (docs/spec/03-data-model.md). */
import type { DownloadState } from '../downloads/types';
import type { TriState } from '../settings/registry';
import type { ChapterInfo, MangaDetails, MangaRef, PublicationStatus } from '../sources/types';

export interface Series {
  id: number;
  sourceId: string;
  url: string;
  title: string;
  author: string | null;
  artist: string | null;
  description: string | null;
  genres: string[];
  status: PublicationStatus;
  coverUrl: string | null;
  inLibrary: boolean;
  dateAdded: number;
  detailsFetchedAt: number;
  lastRefreshedAt: number;
  chapterSort: ChapterSort | null;
  chapterFilter: ChapterFilter | null;
  /** RDR-01 per-series override; null = use the default. */
  readerMode: string | null;
  /** HIS-05: total foreground reading time in this series. */
  readDurationMs: number;
  /** RDR-21: pages joined into one shown page (0 = off). */
  stitchPages: number;
  /** RDR-21: leading pages shown on their own before stitching starts. */
  stitchOffset: number;
}

export interface Chapter {
  id: number;
  mangaId: number;
  url: string;
  name: string;
  number: number;
  volume: number;
  scanlator: string | null;
  uploadDate: number;
  sourceOrder: number;
  read: boolean;
  bookmark: boolean;
  lastPageRead: number;
  pageCount: number;
  dateFetched: number;
  removedAt: number;
  downloaded: boolean;
  /** HIS-05: reading time recorded for this chapter (0 once its history entry is removed). */
  readDurationMs: number;
}

export type ChapterSort = { by: 'source' | 'number' | 'date'; desc: boolean };
export type ChapterFilter = Partial<Record<'unread' | 'downloaded' | 'bookmarked', TriState>>;

export type LibrarySortField = 'title' | 'totalChapters' | 'unreadCount' | 'lastRead' | 'latestChapter' | 'dateAdded';
export type LibraryFilterKey = 'downloaded' | 'unread' | 'started' | 'bookmarked' | 'completed';

/** One library grid item with live counts (LIB-07). */
export interface LibraryItem {
  id: number;
  sourceId: string;
  sourceName: string;
  sourceMissing: boolean;
  url: string;
  title: string;
  author: string | null;
  artist: string | null;
  genres: string[];
  status: PublicationStatus;
  coverUrl: string | null;
  dateAdded: number;
  totalChapters: number;
  unreadCount: number;
  downloadedCount: number;
  bookmarkedCount: number;
  startedCount: number;
  lastReadAt: number;
  latestChapterAt: number;
}

export type LibrarySort = { by: LibrarySortField; desc: boolean };

/** LIB-14: a user-defined library group. */
export interface Category {
  id: number;
  name: string;
  /** Overrides library.sort on this category's tab; null = the library sort. */
  sort: LibrarySort | null;
  /** Library series in it. */
  count: number;
}

export interface LibraryQuery {
  sort: LibrarySort;
  /** LIB-14: one category's series; 0 = those in none ("Default"); omitted = all. */
  category?: number;
  filter: Record<LibraryFilterKey, TriState>;
  /** Source ids to include (OR); empty = all. */
  sources: string[];
  search: string;
}

export interface SyncResult {
  added: number[];
  updated: number;
  removed: number;
}

export class CategoryError extends Error {
  constructor(readonly reason: 'duplicate' | 'empty') {
    super(`category name ${reason}`);
    this.name = 'CategoryError';
  }
}

/** HIS-01: one row per series, its most recently read chapter. */
export interface HistoryEntry {
  mangaId: number;
  title: string;
  coverUrl: string | null;
  sourceId: string;
  sourceMissing: boolean;
  chapterId: number;
  chapterName: string;
  chapterNumber: number;
  chapterRead: boolean;
  chapterDownloaded: boolean;
  lastReadAt: number;
  /** HIS-05: total reading time in the series. */
  readDurationMs: number;
}

/** LIB-12: a chapter found by a refresh after its series joined the library. */
export interface UpdateEntry {
  chapterId: number;
  mangaId: number;
  title: string;
  coverUrl: string | null;
  sourceId: string;
  chapterName: string;
  chapterNumber: number;
  read: boolean;
  /** Download state, null when not queued. */
  download: DownloadState | null;
  dateFetched: number;
}

export interface HistoryQuery {
  search: string;
  limit: number;
  offset: number;
}

/** RDR-11/12 progress write. `read: true` also resets lastPageRead to 0. */
export interface ProgressUpdate {
  lastPageRead?: number;
  pageCount?: number;
  read?: boolean;
}

/** Persistence port for series, chapters and the library. */
export interface LibraryRepository {
  /** DAT-03: insert or update catalogue fields; returns the row id. */
  upsertFromRef(sourceId: string, ref: MangaRef): number;
  /** Ids for refs already in the library, for badges (BRW-04/07). */
  libraryUrls(sourceId: string): Set<string>;
  getSeries(id: number): Series | null;
  findSeries(sourceId: string, url: string): Series | null;
  /** PLG-10 merge. */
  applyDetails(id: number, details: MangaDetails): void;
  /** DAT-06/07, one transaction. */
  syncChapters(id: number, list: ChapterInfo[]): SyncResult;
  getChapters(mangaId: number): Chapter[];
  setInLibrary(ids: number[], inLibrary: boolean): void;
  setChapterSort(id: number, sort: ChapterSort | null, filter: ChapterFilter | null): void;
  setRead(chapterIds: number[], read: boolean): void;
  setBookmark(chapterIds: number[], bookmark: boolean): void;
  /** LIB-06: marks every chapter of the series read/unread in one transaction. */
  setSeriesRead(mangaIds: number[], read: boolean): void;
  library(q: LibraryQuery): LibraryItem[];
  librarySources(): { id: string; name: string }[];
  /** Other library series with the same title, case-insensitive, from another source. */
  sameTitleElsewhere(id: number): { title: string; sourceName: string } | null;
  getChapter(id: number): Chapter | null;
  /** Every stored series of a source (DAT-05 reconciliation). */
  listSeries(sourceId: string): { id: number; title: string }[];
  /** RDR-01: null resets to the default mode. */
  setReaderMode(mangaId: number, mode: string | null): void;
  /** RDR-21: page stitching for this series. */
  setStitch(mangaId: number, stitch: { pages: number; offset: number }): void;
  saveProgress(chapterId: number, p: ProgressUpdate): void;
  /** RDR-13: upsert the history row with lastReadAt = at. */
  touchHistory(chapterId: number, at: number): void;
  addReadDuration(chapterId: number, ms: number): void;
  totalReadMs(): number;
  history(q: HistoryQuery): HistoryEntry[];
  /**
   * LIB-13: copies a series' reading state onto another (source migration). With
   * `chapters`, chapters are matched by number (> -1): read, bookmark, the page
   * reached in unread chapters and their history carry over, plus the reading
   * time. With `settings`, the reader mode, chapter sort and filter, stitching and
   * notes and categories carry over. One transaction.
   */
  copyState(fromId: number, toId: number, opts: { chapters: boolean; settings: boolean }): void;
  /** LIB-14: categories in display order, with library counts. */
  categories(): Category[];
  /** Library series in no category. */
  uncategorizedCount(): number;
  /** Returns the new id; throws CategoryError('duplicate' | 'empty'). */
  createCategory(name: string): number;
  renameCategory(id: number, name: string): void;
  deleteCategory(id: number): void;
  /** Moves a category one place up (-1) or down (+1). */
  moveCategory(id: number, delta: -1 | 1): void;
  setCategorySort(id: number, sort: LibrarySort | null): void;
  seriesCategories(mangaId: number): number[];
  /** Replaces the categories of each series with `categoryIds`. */
  setSeriesCategories(mangaIds: number[], categoryIds: number[]): void;
  /** LIB-12: newest first. */
  updates(q: { limit: number; offset: number }): UpdateEntry[];
  /** HIS-03: never touches read flags or progress. */
  removeHistory(chapterIds: number[]): void;
  removeSeriesHistory(mangaId: number): void;
  clearHistory(): void;
  subscribe(listener: () => void): () => void;
}

/** Stored series and chapters as features see them (docs/spec/03-data-model.md). */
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

export interface LibraryQuery {
  sort: { by: LibrarySortField; desc: boolean };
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
  subscribe(listener: () => void): () => void;
}

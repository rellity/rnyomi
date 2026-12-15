/**
 * Series, chapters and library queries over SQLite (docs/spec/03-data-model.md,
 * library.md, manga-details.md). Implements the domain LibraryRepository.
 */
import { parseChapterNumber } from '../../domain/library/chapters';
import { CategoryError } from '../../domain/library/types';
import type {
  Category,
  Chapter,
  ChapterFilter,
  HistoryEntry,
  HistoryQuery,
  UpdateEntry,
  ChapterSort,
  LibraryItem,
  LibraryQuery,
  LibraryRepository,
  LibrarySort,
  LibrarySortField,
  ProgressUpdate,
  Series,
  SyncResult,
} from '../../domain/library/types';
import type { TriState } from '../../domain/settings/registry';
import type { ChapterInfo, MangaDetails, MangaRef, PublicationStatus } from '../../domain/sources/types';
import type { Database, SqlParam } from '../db/driver';

const STATUSES: PublicationStatus[] = ['unknown', 'ongoing', 'completed', 'hiatus', 'cancelled', 'licensed'];
const statusCode = (s: PublicationStatus) => Math.max(0, STATUSES.indexOf(s));

interface MangaRow {
  id: number;
  sourceId: string;
  url: string;
  title: string;
  author: string | null;
  artist: string | null;
  description: string | null;
  genres: string;
  status: number;
  coverUrl: string | null;
  inLibrary: number;
  dateAdded: number;
  detailsFetchedAt: number;
  lastRefreshedAt: number;
  chapterSort: string | null;
  chapterFilter: string | null;
  readerMode: string | null;
  readDurationMs: number;
  stitchPages: number;
  stitchOffset: number;
}

interface ChapterRow {
  id: number;
  mangaId: number;
  url: string;
  name: string;
  number: number;
  volume: number;
  scanlator: string | null;
  uploadDate: number;
  sourceOrder: number;
  read: number;
  bookmark: number;
  lastPageRead: number;
  pageCount: number;
  dateFetched: number;
  removedAt: number;
  downloaded: number;
  readDurationMs: number;
}

const parseJson = <T>(s: string | null, fallback: T): T => {
  if (s === null) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};

const toSeries = (r: MangaRow): Series => ({
  id: r.id,
  sourceId: r.sourceId,
  url: r.url,
  title: r.title,
  author: r.author,
  artist: r.artist,
  description: r.description,
  genres: parseJson<string[]>(r.genres, []),
  status: STATUSES[r.status] ?? 'unknown',
  coverUrl: r.coverUrl,
  inLibrary: !!r.inLibrary,
  dateAdded: r.dateAdded,
  detailsFetchedAt: r.detailsFetchedAt,
  lastRefreshedAt: r.lastRefreshedAt,
  chapterSort: parseJson<ChapterSort | null>(r.chapterSort, null),
  chapterFilter: parseJson<ChapterFilter | null>(r.chapterFilter, null),
  readerMode: r.readerMode,
  readDurationMs: r.readDurationMs,
  stitchPages: r.stitchPages,
  stitchOffset: r.stitchOffset,
});

const toChapter = (r: ChapterRow): Chapter => ({
  ...r,
  read: !!r.read,
  bookmark: !!r.bookmark,
  downloaded: !!r.downloaded,
});

/** Lower-case and strip diacritics (LIB-04). */
export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const CHAPTER_COLS = `c.id, c.mangaId, c.url, c.name, c.number, c.volume, c.scanlator, c.uploadDate, c.sourceOrder,
  c.read, c.bookmark, c.lastPageRead, c.pageCount, c.dateFetched, c.removedAt,
  (COALESCE(d.state = 'done', 0) OR EXISTS (SELECT 1 FROM manga lm WHERE lm.id = c.mangaId AND lm.sourceId = 'local')) AS downloaded,
  COALESCE((SELECT h.readDurationMs FROM history h WHERE h.chapterId = c.id), 0) AS readDurationMs`;

export class LibraryStore implements LibraryRepository {
  private listeners = new Set<() => void>();
  private batch = 0;
  private dirty = false;

  constructor(
    private readonly db: Database,
    private readonly now: () => number = Date.now,
  ) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Lets other stores whose data feeds these queries (downloads) notify subscribers. */
  notifyChanged(): void {
    this.changed();
  }

  private changed(): void {
    if (this.batch > 0) {
      this.dirty = true;
      return;
    }
    this.listeners.forEach((l) => l());
  }

  private tx<T>(fn: () => T): T {
    this.batch++;
    try {
      return this.db.transaction(fn);
    } finally {
      this.batch--;
      if (this.batch === 0 && this.dirty) {
        this.dirty = false;
        this.listeners.forEach((l) => l());
      }
    }
  }

  // ---- series ----------------------------------------------------------------

  upsertFromRef(sourceId: string, ref: MangaRef): number {
    const existing = this.db.get<{ id: number }>('SELECT id FROM manga WHERE sourceId = ? AND url = ?', [sourceId, ref.url]);
    if (existing) {
      // Catalogue data must not overwrite fuller details already fetched.
      this.db.run(
        `UPDATE manga SET title = CASE WHEN detailsFetchedAt = 0 THEN ? ELSE title END,
           coverUrl = CASE WHEN detailsFetchedAt = 0 OR coverUrl IS NULL THEN COALESCE(?, coverUrl) ELSE coverUrl END,
           lastOpenedAt = ?
         WHERE id = ?`,
        [ref.title, ref.coverUrl ?? null, this.now(), existing.id],
      );
      return existing.id;
    }
    this.db.run('INSERT INTO manga (sourceId, url, title, coverUrl, lastOpenedAt) VALUES (?, ?, ?, ?, ?)', [
      sourceId,
      ref.url,
      ref.title,
      ref.coverUrl ?? null,
      this.now(),
    ]);
    const id = this.db.get<{ id: number }>('SELECT last_insert_rowid() AS id')!.id;
    this.changed();
    return id;
  }

  /**
   * DAT-04: removes series that are not in the library, have no history and no
   * downloads, and were last opened or fetched more than `maxAgeMs` ago.
   */
  collectGarbage(maxAgeMs = 7 * 24 * 3_600_000): number {
    const cutoff = this.now() - maxAgeMs;
    const r = this.db.run(
      `DELETE FROM manga WHERE inLibrary = 0
         AND MAX(lastOpenedAt, detailsFetchedAt, lastRefreshedAt) < ?
         AND NOT EXISTS (SELECT 1 FROM chapter c JOIN history h ON h.chapterId = c.id WHERE c.mangaId = manga.id)
         AND NOT EXISTS (SELECT 1 FROM chapter c JOIN download d ON d.chapterId = c.id WHERE c.mangaId = manga.id)`,
      [cutoff],
    );
    if (r.changes) this.changed();
    return r.changes;
  }

  /** DAT-10: clears `coverLocal` on series that left the library; returns the cover URIs still in use. */
  releaseLocalCovers(): Set<string> {
    this.db.run('UPDATE manga SET coverLocal = NULL WHERE inLibrary = 0 AND coverLocal IS NOT NULL');
    return new Set(
      this.db.all<{ coverLocal: string }>('SELECT coverLocal FROM manga WHERE coverLocal IS NOT NULL').map((r) => r.coverLocal),
    );
  }

  libraryUrls(sourceId: string): Set<string> {
    return new Set(this.db.all<{ url: string }>('SELECT url FROM manga WHERE sourceId = ? AND inLibrary = 1', [sourceId]).map((r) => r.url));
  }

  private seriesWhere(where: string, args: SqlParam[]): Series | null {
    const r = this.db.get<MangaRow>(
      `SELECT id, sourceId, url, title, author, artist, description, genres, status, coverUrl, inLibrary, dateAdded,
         detailsFetchedAt, lastRefreshedAt, chapterSort, chapterFilter, readerMode, readDurationMs, stitchPages, stitchOffset FROM manga WHERE ${where}`,
      args,
    );
    return r ? toSeries(r) : null;
  }

  getSeries(id: number): Series | null {
    return this.seriesWhere('id = ?', [id]);
  }

  findSeries(sourceId: string, url: string): Series | null {
    return this.seriesWhere('sourceId = ? AND url = ?', [sourceId, url]);
  }

  /** PLG-10: undefined keeps the stored value; empty string or array clears it. */
  applyDetails(id: number, d: MangaDetails): void {
    const sets: string[] = [];
    const args: SqlParam[] = [];
    const text = (col: string, v: string | undefined, nullable = true) => {
      if (v === undefined) return;
      if (v === '' && !nullable) return; // title cannot be cleared
      sets.push(`${col} = ?`);
      args.push(v === '' ? null : v);
    };
    text('title', d.title, false);
    text('author', d.author);
    text('artist', d.artist);
    text('description', d.description);
    text('coverUrl', d.coverUrl);
    if (d.genres !== undefined) {
      sets.push('genres = ?');
      args.push(JSON.stringify(d.genres));
    }
    if (d.status !== undefined) {
      sets.push('status = ?');
      args.push(statusCode(d.status));
    }
    sets.push('detailsFetchedAt = ?');
    args.push(this.now());
    this.db.run(`UPDATE manga SET ${sets.join(', ')} WHERE id = ?`, [...args, id]);
    this.changed();
  }

  setInLibrary(ids: number[], inLibrary: boolean): void {
    this.tx(() => {
      for (const id of ids) {
        if (inLibrary) this.db.run('UPDATE manga SET inLibrary = 1, dateAdded = ? WHERE id = ? AND inLibrary = 0', [this.now(), id]);
        else this.db.run('UPDATE manga SET inLibrary = 0 WHERE id = ?', [id]);
      }
      this.changed();
    });
  }

  setChapterSort(id: number, sort: ChapterSort | null, filter: ChapterFilter | null): void {
    this.db.run('UPDATE manga SET chapterSort = ?, chapterFilter = ? WHERE id = ?', [
      sort ? JSON.stringify(sort) : null,
      filter ? JSON.stringify(filter) : null,
      id,
    ]);
    this.changed();
  }

  sameTitleElsewhere(id: number): { title: string; sourceName: string } | null {
    return (
      this.db.get<{ title: string; sourceName: string }>(
        `SELECT m.title, s.name AS sourceName FROM manga m JOIN source s ON s.id = m.sourceId
         JOIN manga me ON me.id = ? WHERE m.inLibrary = 1 AND m.id != me.id AND m.sourceId != me.sourceId
           AND lower(m.title) = lower(me.title) LIMIT 1`,
        [id],
      ) ?? null
    );
  }

  // ---- chapters --------------------------------------------------------------

  getChapters(mangaId: number): Chapter[] {
    return this.db
      .all<ChapterRow>(
        `SELECT ${CHAPTER_COLS} FROM chapter c LEFT JOIN download d ON d.chapterId = c.id
         WHERE c.mangaId = ? ORDER BY c.sourceOrder`,
        [mangaId],
      )
      .map(toChapter);
  }

  /** DAT-06 and DAT-07. */
  syncChapters(mangaId: number, list: ChapterInfo[]): SyncResult {
    const now = this.now();
    return this.tx(() => {
      const stored = new Map(
        this.db
          .all<{ id: number; url: string; read: number; number: number; removedAt: number; keep: number }>(
            `SELECT c.id, c.url, c.read, c.number, c.removedAt,
               (EXISTS (SELECT 1 FROM download d WHERE d.chapterId = c.id) OR EXISTS (SELECT 1 FROM history h WHERE h.chapterId = c.id)) AS keep
             FROM chapter c WHERE c.mangaId = ?`,
            [mangaId],
          )
          .map((r) => [r.url, r]),
      );
      const seen = new Set<string>();
      const added: number[] = [];
      let updated = 0;
      const pending: { info: ChapterInfo; order: number; number: number }[] = [];

      list.forEach((info, i) => {
        if (seen.has(info.url)) return;
        seen.add(info.url);
        const number = info.number ?? parseChapterNumber(info.name);
        const s = stored.get(info.url);
        if (s) {
          this.db.run(
            `UPDATE chapter SET name = ?, number = ?, volume = ?, scanlator = ?, uploadDate = ?, sourceOrder = ?, removedAt = 0 WHERE id = ?`,
            [info.name, number, info.volume ?? -1, info.scanlator ?? null, info.uploadDate ?? 0, i, s.id],
          );
          updated++;
        } else {
          pending.push({ info, order: i, number });
        }
      });

      // Step 3: soft-remove chapters that disappeared, before inserting, so DAT-07 can see them.
      let removed = 0;
      const readRemovedNumbers = new Set<number>();
      for (const s of stored.values()) {
        if (seen.has(s.url)) continue;
        if (s.keep || s.removedAt) {
          if (!s.removedAt) this.db.run('UPDATE chapter SET removedAt = ? WHERE id = ?', [now, s.id]);
        } else {
          this.db.run('DELETE FROM chapter WHERE id = ?', [s.id]);
        }
        if (!s.removedAt) removed++;
        if (s.read && s.number >= 0) readRemovedNumbers.add(s.number);
      }

      for (const { info, order, number } of pending) {
        const read = number >= 0 && readRemovedNumbers.has(number) ? 1 : 0; // DAT-07
        this.db.run(
          `INSERT INTO chapter (mangaId, url, name, number, volume, scanlator, uploadDate, sourceOrder, read, dateFetched)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [mangaId, info.url, info.name, number, info.volume ?? -1, info.scanlator ?? null, info.uploadDate ?? 0, order, read, now],
        );
        added.push(this.db.get<{ id: number }>('SELECT last_insert_rowid() AS id')!.id);
      }
      this.db.run('UPDATE manga SET lastRefreshedAt = ? WHERE id = ?', [now, mangaId]);
      this.changed();
      return { added, updated, removed };
    });
  }

  getChapter(id: number): Chapter | null {
    const r = this.db.get<ChapterRow>(
      `SELECT ${CHAPTER_COLS} FROM chapter c LEFT JOIN download d ON d.chapterId = c.id WHERE c.id = ?`,
      [id],
    );
    return r ? toChapter(r) : null;
  }

  /** DAT-10: records the persistent cover copy (null clears it). */
  setCoverLocal(id: number, path: string | null): void {
    this.db.run('UPDATE manga SET coverLocal = ? WHERE id = ?', [path, id]);
    this.changed();
  }

  listSeries(sourceId: string): { id: number; title: string }[] {
    return this.db.all<{ id: number; title: string }>('SELECT id, title FROM manga WHERE sourceId = ?', [sourceId]);
  }

  setReaderMode(mangaId: number, mode: string | null): void {
    this.db.run('UPDATE manga SET readerMode = ? WHERE id = ?', [mode, mangaId]);
    this.changed();
  }

  setStitch(mangaId: number, stitch: { pages: number; offset: number }): void {
    const clamp = (n: number) => Math.max(0, Math.min(50, Math.round(n) || 0));
    this.db.run('UPDATE manga SET stitchPages = ?, stitchOffset = ? WHERE id = ?', [clamp(stitch.pages), clamp(stitch.offset), mangaId]);
    this.changed();
  }

  saveProgress(chapterId: number, p: ProgressUpdate): void {
    const sets: string[] = [];
    const args: SqlParam[] = [];
    if (p.read) sets.push('read = 1', 'lastPageRead = 0');
    else if (p.lastPageRead !== undefined) {
      sets.push('lastPageRead = ?');
      args.push(Math.max(0, Math.floor(p.lastPageRead)));
    }
    if (p.pageCount !== undefined) {
      sets.push('pageCount = ?');
      args.push(p.pageCount);
    }
    if (!sets.length) return;
    this.db.run(`UPDATE chapter SET ${sets.join(', ')} WHERE id = ?`, [...args, chapterId]);
    this.changed();
  }

  // ---- history ----------------------------------------------------------------

  touchHistory(chapterId: number, at: number): void {
    this.db.run(
      `INSERT INTO history (chapterId, lastReadAt) VALUES (?, ?)
       ON CONFLICT(chapterId) DO UPDATE SET lastReadAt = excluded.lastReadAt`,
      [chapterId, at],
    );
    this.changed();
  }

  /** RDR-13 / HIS-05: adds foreground reading time to the chapter, its series and the overall total. */
  addReadDuration(chapterId: number, ms: number): void {
    const add = Math.round(ms);
    if (add <= 0) return;
    this.tx(() => {
      this.db.run('UPDATE history SET readDurationMs = readDurationMs + ? WHERE chapterId = ?', [add, chapterId]);
      this.db.run('UPDATE manga SET readDurationMs = readDurationMs + ? WHERE id = (SELECT mangaId FROM chapter WHERE id = ?)', [add, chapterId]);
      this.db.run('INSERT INTO read_total (id, ms) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET ms = ms + excluded.ms', [add]);
    });
    this.changed();
  }

  /** HIS-05: lifetime reading time across all series (survives clearing history). */
  totalReadMs(): number {
    return this.db.get<{ ms: number }>('SELECT ms FROM read_total WHERE id = 1')?.ms ?? 0;
  }

  copyState(fromId: number, toId: number, opts: { chapters: boolean; settings: boolean }): void {
    if (fromId === toId) return;
    this.tx(() => {
      if (opts.chapters) {
        type C = { id: number; number: number; read: number; bookmark: number; lastPageRead: number; pageCount: number };
        const cols = 'id, number, read, bookmark, lastPageRead, pageCount';
        const from = this.db.all<C>(`SELECT ${cols} FROM chapter WHERE mangaId = ? AND number >= 0`, [fromId]);
        const to = this.db.all<C>(`SELECT ${cols} FROM chapter WHERE mangaId = ? AND number >= 0 AND removedAt = 0`, [toId]);
        // Several chapters can share a number (scanlators): merge their state per number.
        const byNumber = new Map<number, { read: boolean; bookmark: boolean; page: number; pageCount: number; ids: number[] }>();
        for (const c of from) {
          const m = byNumber.get(c.number) ?? { read: false, bookmark: false, page: 0, pageCount: 0, ids: [] };
          m.read ||= !!c.read;
          m.bookmark ||= !!c.bookmark;
          if (!c.read && c.lastPageRead > m.page) {
            m.page = c.lastPageRead;
            m.pageCount = c.pageCount;
          }
          m.ids.push(c.id);
          byNumber.set(c.number, m);
        }
        for (const c of to) {
          const m = byNumber.get(c.number);
          if (!m) continue;
          const read = !!c.read || m.read;
          this.db.run('UPDATE chapter SET read = ?, bookmark = ?, lastPageRead = ?, pageCount = ? WHERE id = ?', [
            read ? 1 : 0,
            c.bookmark || m.bookmark ? 1 : 0,
            read ? 0 : Math.max(c.lastPageRead, m.page),
            read ? c.pageCount : c.lastPageRead >= m.page ? c.pageCount : m.pageCount,
            c.id,
          ]);
          const h = this.db.get<{ lastReadAt: number; readDurationMs: number }>(
            `SELECT MAX(lastReadAt) AS lastReadAt, COALESCE(SUM(readDurationMs), 0) AS readDurationMs FROM history
             WHERE chapterId IN (${m.ids.map(() => '?').join(',')})`,
            m.ids,
          );
          if (h?.lastReadAt) {
            this.db.run(
              `INSERT INTO history (chapterId, lastReadAt, readDurationMs) VALUES (?, ?, ?)
               ON CONFLICT(chapterId) DO UPDATE SET lastReadAt = MAX(lastReadAt, excluded.lastReadAt),
                 readDurationMs = readDurationMs + excluded.readDurationMs`,
              [c.id, h.lastReadAt, h.readDurationMs],
            );
          }
        }
        this.db.run('UPDATE manga SET readDurationMs = readDurationMs + (SELECT readDurationMs FROM manga WHERE id = ?) WHERE id = ?', [fromId, toId]);
      }
      if (opts.settings) {
        this.db.run('INSERT OR IGNORE INTO manga_category (mangaId, categoryId) SELECT ?, categoryId FROM manga_category WHERE mangaId = ?', [toId, fromId]);
        this.db.run(
          `UPDATE manga SET (readerMode, chapterSort, chapterFilter, stitchPages, stitchOffset, notes) =
             (SELECT readerMode, chapterSort, chapterFilter, stitchPages, stitchOffset, notes FROM manga WHERE id = ?)
           WHERE id = ?`,
          [fromId, toId],
        );
      }
    });
    this.changed();
  }

  // ---- categories (LIB-14) ----------------------------------------------------

  categories(): Category[] {
    return this.db
      .all<{ id: number; name: string; sort: string | null; count: number }>(
        `SELECT c.id, c.name, c.sort,
           (SELECT COUNT(*) FROM manga_category mc JOIN manga m ON m.id = mc.mangaId WHERE mc.categoryId = c.id AND m.inLibrary = 1) AS count
         FROM category c ORDER BY c.position, c.id`,
      )
      .map((r) => ({ ...r, sort: parseSort(r.sort) }));
  }

  uncategorizedCount(): number {
    return (
      this.db.get<{ n: number }>(
        'SELECT COUNT(*) AS n FROM manga m WHERE m.inLibrary = 1 AND NOT EXISTS (SELECT 1 FROM manga_category mc WHERE mc.mangaId = m.id)',
      )?.n ?? 0
    );
  }

  createCategory(name: string): number {
    const n = this.categoryName(name);
    const pos = this.db.get<{ p: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM category')?.p ?? 0;
    const r = this.db.run('INSERT INTO category (name, position) VALUES (?, ?)', [n, pos]);
    this.changed();
    return r.lastInsertRowId;
  }

  renameCategory(id: number, name: string): void {
    const n = this.categoryName(name, id);
    this.db.run('UPDATE category SET name = ? WHERE id = ?', [n, id]);
    this.changed();
  }

  deleteCategory(id: number): void {
    this.db.run('DELETE FROM category WHERE id = ?', [id]);
    this.changed();
  }

  moveCategory(id: number, delta: -1 | 1): void {
    this.tx(() => {
      const ids = this.db.all<{ id: number }>('SELECT id FROM category ORDER BY position, id').map((r) => r.id);
      const i = ids.indexOf(id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
      ids.forEach((cid, pos) => this.db.run('UPDATE category SET position = ? WHERE id = ?', [pos, cid]));
    });
    this.changed();
  }

  setCategorySort(id: number, sort: LibrarySort | null): void {
    this.db.run('UPDATE category SET sort = ? WHERE id = ?', [sort ? JSON.stringify(sort) : null, id]);
    this.changed();
  }

  seriesCategories(mangaId: number): number[] {
    return this.db.all<{ categoryId: number }>('SELECT categoryId FROM manga_category WHERE mangaId = ? ORDER BY categoryId', [mangaId]).map((r) => r.categoryId);
  }

  setSeriesCategories(mangaIds: number[], categoryIds: number[]): void {
    this.tx(() => {
      for (const m of mangaIds) {
        this.db.run('DELETE FROM manga_category WHERE mangaId = ?', [m]);
        for (const c of new Set(categoryIds)) this.db.run('INSERT OR IGNORE INTO manga_category (mangaId, categoryId) VALUES (?, ?)', [m, c]);
      }
    });
    this.changed();
  }

  private categoryName(name: string, except?: number): string {
    const n = name.trim().replace(/\s+/g, ' ');
    if (!n) throw new CategoryError('empty');
    const clash = this.db.get<{ id: number }>('SELECT id FROM category WHERE name = ? COLLATE NOCASE', [n]);
    if (clash && clash.id !== except) throw new CategoryError('duplicate');
    return n;
  }

  updates(q: { limit: number; offset: number }): UpdateEntry[] {
    type Row = Omit<UpdateEntry, 'read'> & { read: number };
    // Chapters fetched when the series was added are its back catalogue, not updates.
    return this.db
      .all<Row>(
        `SELECT c.id AS chapterId, m.id AS mangaId, m.title, COALESCE(m.coverLocal, m.coverUrl) AS coverUrl, m.sourceId,
           c.name AS chapterName, c.number AS chapterNumber, c.read, d.state AS download, c.dateFetched
         FROM chapter c
         JOIN manga m ON m.id = c.mangaId
         LEFT JOIN download d ON d.chapterId = c.id
         WHERE m.inLibrary = 1 AND c.removedAt = 0 AND c.dateFetched > m.dateAdded
         ORDER BY c.dateFetched DESC, m.title COLLATE NOCASE, c.mangaId, c.sourceOrder ASC
         LIMIT ? OFFSET ?`,
        [q.limit, q.offset],
      )
      .map((r) => ({ ...r, read: !!r.read, download: r.download ?? null }));
  }

  history(q: HistoryQuery): HistoryEntry[] {
    const select = `SELECT m.id AS mangaId, m.title, COALESCE(m.coverLocal, m.coverUrl) AS coverUrl, m.sourceId, s.pluginId,
         c.id AS chapterId, c.name AS chapterName, c.number AS chapterNumber, c.read AS chapterRead,
         (COALESCE(d.state = 'done', 0) OR m.sourceId = 'local') AS chapterDownloaded, h.lastReadAt,
         m.readDurationMs
       FROM history h
       JOIN chapter c ON c.id = h.chapterId
       JOIN manga m ON m.id = c.mangaId
       LEFT JOIN source s ON s.id = m.sourceId
       LEFT JOIN download d ON d.chapterId = c.id
       WHERE h.chapterId = (
         SELECT h2.chapterId FROM history h2 JOIN chapter c2 ON c2.id = h2.chapterId
         WHERE c2.mangaId = m.id ORDER BY h2.lastReadAt DESC, h2.chapterId DESC LIMIT 1)
       ORDER BY h.lastReadAt DESC, m.id DESC`;
    type Row = Omit<HistoryEntry, 'sourceMissing' | 'chapterRead' | 'chapterDownloaded'> & {
      pluginId: string | null;
      chapterRead: number;
      chapterDownloaded: number | null;
    };
    const search = q.search.trim();
    const rows = search
      ? this.db.all<Row>(select).filter((r) => fold(r.title).includes(fold(search))).slice(q.offset, q.offset + q.limit)
      : this.db.all<Row>(`${select} LIMIT ? OFFSET ?`, [q.limit, q.offset]);
    return rows.map(({ pluginId, chapterRead, chapterDownloaded, ...r }) => ({
      ...r,
      chapterRead: !!chapterRead,
      chapterDownloaded: !!chapterDownloaded,
      sourceMissing: r.sourceId !== 'local' && !pluginId,
    }));
  }

  removeHistory(chapterIds: number[]): void {
    this.tx(() => {
      for (const id of chapterIds) this.db.run('DELETE FROM history WHERE chapterId = ?', [id]);
      this.changed();
    });
  }

  removeSeriesHistory(mangaId: number): void {
    this.db.run('DELETE FROM history WHERE chapterId IN (SELECT id FROM chapter WHERE mangaId = ?)', [mangaId]);
    this.changed();
  }

  clearHistory(): void {
    this.db.run('DELETE FROM history');
    this.changed();
  }

  setRead(chapterIds: number[], read: boolean): void {
    this.tx(() => {
      for (const id of chapterIds) {
        this.db.run(`UPDATE chapter SET read = ?${read ? '' : ', lastPageRead = 0'} WHERE id = ?`, [read ? 1 : 0, id]);
      }
      this.changed();
    });
  }

  setBookmark(chapterIds: number[], bookmark: boolean): void {
    this.tx(() => {
      for (const id of chapterIds) this.db.run('UPDATE chapter SET bookmark = ? WHERE id = ?', [bookmark ? 1 : 0, id]);
      this.changed();
    });
  }

  setSeriesRead(mangaIds: number[], read: boolean): void {
    this.tx(() => {
      for (const id of mangaIds) {
        this.db.run(`UPDATE chapter SET read = ?${read ? '' : ', lastPageRead = 0'} WHERE mangaId = ? AND removedAt = 0`, [read ? 1 : 0, id]);
      }
      this.changed();
    });
  }

  // ---- library ------------------------------------------------------------------

  librarySources(): { id: string; name: string }[] {
    return this.db.all<{ id: string; name: string }>(
      'SELECT DISTINCT s.id, s.name FROM manga m JOIN source s ON s.id = m.sourceId WHERE m.inLibrary = 1 ORDER BY s.name COLLATE NOCASE',
    );
  }

  library(q: LibraryQuery): LibraryItem[] {
    const rows = this.db.all<Omit<LibraryItem, 'genres' | 'status' | 'sourceMissing'> & { genres: string; status: number; pluginId: string | null }>(
      `SELECT m.id, m.sourceId, s.name AS sourceName, s.pluginId, m.url, m.title, m.author, m.artist, m.genres, m.status,
         COALESCE(m.coverLocal, m.coverUrl) AS coverUrl, m.dateAdded,
         COUNT(c.id) AS totalChapters,
         COALESCE(SUM(c.read = 0), 0) AS unreadCount,
         COALESCE(SUM(COALESCE(d.state = 'done', 0) OR m.sourceId = 'local'), 0) AS downloadedCount,
         COALESCE(SUM(c.bookmark = 1), 0) AS bookmarkedCount,
         COALESCE(SUM(c.read = 1 OR c.lastPageRead > 0), 0) AS startedCount,
         COALESCE(MAX(h.lastReadAt), 0) AS lastReadAt,
         COALESCE(MAX(c.dateFetched), 0) AS latestChapterAt
       FROM manga m
       JOIN source s ON s.id = m.sourceId
       LEFT JOIN chapter c ON c.mangaId = m.id AND c.removedAt = 0
       LEFT JOIN download d ON d.chapterId = c.id
       LEFT JOIN history h ON h.chapterId = c.id
       WHERE m.inLibrary = 1${
         q.category === undefined
           ? ''
           : q.category === 0
             ? ' AND NOT EXISTS (SELECT 1 FROM manga_category mc WHERE mc.mangaId = m.id)'
             : ' AND EXISTS (SELECT 1 FROM manga_category mc WHERE mc.mangaId = m.id AND mc.categoryId = ?)'
       }
       GROUP BY m.id`,
      q.category ? [q.category] : [],
    );
    let items: LibraryItem[] = rows.map(({ pluginId, genres, status, ...r }) => ({
      ...r,
      genres: parseJson<string[]>(genres, []),
      status: STATUSES[status] ?? 'unknown',
      sourceMissing: r.sourceId !== 'local' && pluginId === null,
    }));

    const tri = (state: TriState, value: boolean) => (state === 'ignore' ? true : state === 'include' ? value : !value);
    const f = q.filter;
    items = items.filter(
      (i) =>
        tri(f.downloaded, i.downloadedCount > 0) &&
        tri(f.unread, i.unreadCount > 0) &&
        tri(f.started, i.startedCount > 0) &&
        tri(f.bookmarked, i.bookmarkedCount > 0) &&
        tri(f.completed, i.status === 'completed') &&
        (q.sources.length === 0 || q.sources.includes(i.sourceId)),
    );

    const search = q.search.trim();
    if (search) {
      const genre = /^genre:(.+)$/i.exec(search);
      if (genre) {
        const want = fold(genre[1]!.trim());
        items = items.filter((i) => i.genres.some((g) => fold(g) === want));
      } else {
        const needle = fold(search);
        items = items.filter((i) =>
          [i.title, i.author ?? '', i.artist ?? '', i.sourceName, ...i.genres].some((v) => fold(v).includes(needle)),
        );
      }
    }

    const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
    const key = (i: LibraryItem): number =>
      ({
        title: 0,
        totalChapters: i.totalChapters,
        unreadCount: i.unreadCount,
        lastRead: i.lastReadAt,
        latestChapter: i.latestChapterAt,
        dateAdded: i.dateAdded,
      })[q.sort.by];
    const dir = q.sort.desc ? -1 : 1;
    // LIB-02: ties by title, then id; title sort itself honours direction.
    return items.sort((a, b) => {
      if (q.sort.by === 'title') return dir * (collator.compare(a.title, b.title) || a.id - b.id);
      return dir * (key(a) - key(b)) || collator.compare(a.title, b.title) || a.id - b.id;
    });
  }
}

const SORT_FIELDS: readonly LibrarySortField[] = ['title', 'totalChapters', 'unreadCount', 'lastRead', 'latestChapter', 'dateAdded'];

function parseSort(raw: string | null): LibrarySort | null {
  const v = parseJson<{ by?: unknown; desc?: unknown } | null>(raw, null);
  return v && SORT_FIELDS.includes(v.by as LibrarySortField) && typeof v.desc === 'boolean' ? { by: v.by as LibrarySortField, desc: v.desc } : null;
}

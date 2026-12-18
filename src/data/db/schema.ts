/**
 * Typed Drizzle view of the schema, used by repositories for queries.
 * The SQL in migrations/ is authoritative; schema.test.ts fails if the two drift.
 */
import { sql } from 'drizzle-orm';
import { integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const repo = sqliteTable('repo', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  url: text('url').notNull().unique(),
  name: text('name').notNull(),
  lastFetchedAt: integer('lastFetchedAt').notNull().default(0),
  lastError: text('lastError'),
  indexJson: text('indexJson'),
});

export const plugin = sqliteTable('plugin', {
  id: text('id').primaryKey(),
  repoId: integer('repoId').references(() => repo.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  version: text('version').notNull(),
  apiVersion: text('apiVersion').notNull(),
  lang: text('lang').notNull(),
  nsfw: integer('nsfw', { mode: 'boolean' }).notNull().default(false),
  sha256: text('sha256').notNull(),
  bundlePath: text('bundlePath').notNull(),
  iconPath: text('iconPath'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  installedAt: integer('installedAt').notNull(),
  status: text('status', { enum: ['ok', 'incompatible', 'load_failed'] })
    .notNull()
    .default('ok'),
});

export const source = sqliteTable('source', {
  id: text('id').primaryKey(),
  pluginId: text('pluginId').references(() => plugin.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  lang: text('lang').notNull(),
  baseUrl: text('baseUrl'),
  supportsLatest: integer('supportsLatest', { mode: 'boolean' }).notNull().default(false),
  pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
  lastUsedAt: integer('lastUsedAt').notNull().default(0),
});

export const manga = sqliteTable('manga', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sourceId: text('sourceId')
    .notNull()
    .references(() => source.id),
  url: text('url').notNull(),
  title: text('title').notNull(),
  author: text('author'),
  artist: text('artist'),
  description: text('description'),
  genres: text('genres', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
  status: integer('status').notNull().default(0),
  coverUrl: text('coverUrl'),
  coverLastModified: integer('coverLastModified').notNull().default(0),
  inLibrary: integer('inLibrary', { mode: 'boolean' }).notNull().default(false),
  dateAdded: integer('dateAdded').notNull().default(0),
  detailsFetchedAt: integer('detailsFetchedAt').notNull().default(0),
  lastRefreshedAt: integer('lastRefreshedAt').notNull().default(0),
  readerMode: text('readerMode'),
  chapterSort: text('chapterSort', { mode: 'json' }),
  chapterFilter: text('chapterFilter', { mode: 'json' }),
  notes: text('notes'),
  lastOpenedAt: integer('lastOpenedAt').notNull().default(0),
  coverLocal: text('coverLocal'),
  /** HIS-05 lifetime reading time in this series. */
  readDurationMs: integer('readDurationMs').notNull().default(0),
  /** RDR-21: pages joined into one shown page (0 = off), after stitchOffset single pages. */
  stitchPages: integer('stitchPages').notNull().default(0),
  stitchOffset: integer('stitchOffset').notNull().default(0),
  /** TRN-01: AI translation on for this series. */
  translate: integer('translate', { mode: 'boolean' }).notNull().default(false),
});

export const chapter = sqliteTable('chapter', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  mangaId: integer('mangaId')
    .notNull()
    .references(() => manga.id, { onDelete: 'cascade' }),
  url: text('url').notNull(),
  name: text('name').notNull(),
  number: real('number').notNull().default(-1),
  volume: real('volume').notNull().default(-1),
  scanlator: text('scanlator'),
  uploadDate: integer('uploadDate').notNull().default(0),
  sourceOrder: integer('sourceOrder').notNull(),
  read: integer('read', { mode: 'boolean' }).notNull().default(false),
  bookmark: integer('bookmark', { mode: 'boolean' }).notNull().default(false),
  lastPageRead: integer('lastPageRead').notNull().default(0),
  pageCount: integer('pageCount').notNull().default(0),
  dateFetched: integer('dateFetched').notNull(),
  removedAt: integer('removedAt').notNull().default(0),
});

export const history = sqliteTable('history', {
  chapterId: integer('chapterId')
    .primaryKey()
    .references(() => chapter.id, { onDelete: 'cascade' }),
  lastReadAt: integer('lastReadAt').notNull(),
  readDurationMs: integer('readDurationMs').notNull().default(0),
});

export const download = sqliteTable('download', {
  chapterId: integer('chapterId')
    .primaryKey()
    .references(() => chapter.id, { onDelete: 'cascade' }),
  state: text('state', { enum: ['queued', 'downloading', 'done', 'error', 'paused'] }).notNull(),
  position: integer('position').notNull(),
  pagesDone: integer('pagesDone').notNull().default(0),
  pagesTotal: integer('pagesTotal').notNull().default(0),
  error: text('error'),
  path: text('path'),
  bytes: integer('bytes').notNull().default(0),
  createdAt: integer('createdAt').notNull(),
  completedAt: integer('completedAt').notNull().default(0),
});

export const sourcePref = sqliteTable(
  'source_pref',
  {
    sourceId: text('sourceId')
      .notNull()
      .references(() => source.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    value: text('value').notNull(),
  },
  (t) => [primaryKey({ columns: [t.sourceId, t.key] })],
);

/** LIB-14: user-defined library categories, in `position` order. `sort` overrides library.sort. */
export const category = sqliteTable('category', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  position: integer('position').notNull(),
  sort: text('sort', { mode: 'json' }),
});

export const mangaCategory = sqliteTable(
  'manga_category',
  {
    mangaId: integer('mangaId')
      .notNull()
      .references(() => manga.id, { onDelete: 'cascade' }),
    categoryId: integer('categoryId')
      .notNull()
      .references(() => category.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.mangaId, t.categoryId] })],
);

/** TRN-01: translated pages, per chapter page and target language; `regions` is JSON. */
export const translationPage = sqliteTable(
  'translation_page',
  {
    chapterId: integer('chapterId')
      .notNull()
      .references(() => chapter.id, { onDelete: 'cascade' }),
    pageIndex: integer('pageIndex').notNull(),
    lang: text('lang').notNull(),
    model: text('model').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    regions: text('regions').notNull(),
    createdAt: integer('createdAt').notNull(),
  },
  (t) => [primaryKey({ columns: [t.chapterId, t.pageIndex, t.lang] })],
);

/** TRN-02: a series' glossary and story summary per target language. */
export const translationMemory = sqliteTable(
  'translation_memory',
  {
    mangaId: integer('mangaId')
      .notNull()
      .references(() => manga.id, { onDelete: 'cascade' }),
    lang: text('lang').notNull(),
    glossary: text('glossary').notNull().default('[]'),
    summary: text('summary').notNull().default(''),
    updatedAt: integer('updatedAt').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.mangaId, t.lang] })],
);

/** HIS-05: single-row lifetime reading time across all series. */
export const readTotal = sqliteTable('read_total', {
  id: integer('id').primaryKey(),
  ms: integer('ms').notNull().default(0),
});

export const setting = sqliteTable('setting', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const allTables = {
  repo,
  plugin,
  source,
  manga,
  chapter,
  history,
  read_total: readTotal,
  download,
  source_pref: sourcePref,
  setting,
  category,
  manga_category: mangaCategory,
  translation_page: translationPage,
  translation_memory: translationMemory,
} as const;

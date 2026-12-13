// Schema v1 — see docs/spec/03-data-model.md.
export default /* sql */ `
CREATE TABLE repo (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  url           TEXT    NOT NULL UNIQUE,
  name          TEXT    NOT NULL,
  lastFetchedAt INTEGER NOT NULL DEFAULT 0,
  lastError     TEXT
);

CREATE TABLE plugin (
  id          TEXT    PRIMARY KEY,
  repoId      INTEGER REFERENCES repo(id) ON DELETE SET NULL,
  name        TEXT    NOT NULL,
  version     TEXT    NOT NULL,
  apiVersion  TEXT    NOT NULL,
  lang        TEXT    NOT NULL,
  nsfw        INTEGER NOT NULL DEFAULT 0,
  sha256      TEXT    NOT NULL,
  bundlePath  TEXT    NOT NULL,
  iconPath    TEXT,
  enabled     INTEGER NOT NULL DEFAULT 1,
  installedAt INTEGER NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'incompatible', 'load_failed'))
);

CREATE TABLE source (
  id             TEXT    PRIMARY KEY,
  pluginId       TEXT    REFERENCES plugin(id) ON DELETE SET NULL,
  name           TEXT    NOT NULL,
  lang           TEXT    NOT NULL,
  baseUrl        TEXT,
  supportsLatest INTEGER NOT NULL DEFAULT 0,
  pinned         INTEGER NOT NULL DEFAULT 0,
  lastUsedAt     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE manga (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  sourceId          TEXT    NOT NULL REFERENCES source(id),
  url               TEXT    NOT NULL,
  title             TEXT    NOT NULL,
  author            TEXT,
  artist            TEXT,
  description       TEXT,
  genres            TEXT    NOT NULL DEFAULT '[]' CHECK (json_valid(genres)),
  status            INTEGER NOT NULL DEFAULT 0 CHECK (status BETWEEN 0 AND 5),
  coverUrl          TEXT,
  coverLastModified INTEGER NOT NULL DEFAULT 0,
  inLibrary         INTEGER NOT NULL DEFAULT 0,
  dateAdded         INTEGER NOT NULL DEFAULT 0,
  detailsFetchedAt  INTEGER NOT NULL DEFAULT 0,
  lastRefreshedAt   INTEGER NOT NULL DEFAULT 0,
  readerMode        TEXT,
  chapterSort       TEXT    CHECK (chapterSort IS NULL OR json_valid(chapterSort)),
  chapterFilter     TEXT    CHECK (chapterFilter IS NULL OR json_valid(chapterFilter)),
  notes             TEXT,
  UNIQUE (sourceId, url)
);
CREATE INDEX idx_manga_inLibrary ON manga (inLibrary);
CREATE INDEX idx_manga_title ON manga (title COLLATE NOCASE);

CREATE TABLE chapter (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  mangaId      INTEGER NOT NULL REFERENCES manga(id) ON DELETE CASCADE,
  url          TEXT    NOT NULL,
  name         TEXT    NOT NULL,
  number       REAL    NOT NULL DEFAULT -1,
  volume       REAL    NOT NULL DEFAULT -1,
  scanlator    TEXT,
  uploadDate   INTEGER NOT NULL DEFAULT 0,
  sourceOrder  INTEGER NOT NULL,
  read         INTEGER NOT NULL DEFAULT 0,
  bookmark     INTEGER NOT NULL DEFAULT 0,
  lastPageRead INTEGER NOT NULL DEFAULT 0,
  pageCount    INTEGER NOT NULL DEFAULT 0,
  dateFetched  INTEGER NOT NULL,
  removedAt    INTEGER NOT NULL DEFAULT 0,
  UNIQUE (mangaId, url)
);
CREATE INDEX idx_chapter_manga_removed ON chapter (mangaId, removedAt);
CREATE INDEX idx_chapter_manga_read ON chapter (mangaId, read);

CREATE TABLE history (
  chapterId      INTEGER PRIMARY KEY REFERENCES chapter(id) ON DELETE CASCADE,
  lastReadAt     INTEGER NOT NULL,
  readDurationMs INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_history_lastReadAt ON history (lastReadAt DESC);

CREATE TABLE download (
  chapterId   INTEGER PRIMARY KEY REFERENCES chapter(id) ON DELETE CASCADE,
  state       TEXT    NOT NULL CHECK (state IN ('queued', 'downloading', 'done', 'error', 'paused')),
  position    INTEGER NOT NULL,
  pagesDone   INTEGER NOT NULL DEFAULT 0,
  pagesTotal  INTEGER NOT NULL DEFAULT 0,
  error       TEXT,
  path        TEXT,
  bytes       INTEGER NOT NULL DEFAULT 0,
  createdAt   INTEGER NOT NULL,
  completedAt INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE source_pref (
  sourceId TEXT NOT NULL REFERENCES source(id) ON DELETE CASCADE,
  key      TEXT NOT NULL,
  value    TEXT NOT NULL CHECK (json_valid(value)),
  PRIMARY KEY (sourceId, key)
);

CREATE TABLE setting (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL CHECK (json_valid(value))
);

-- The built-in local source always exists (docs/spec/05-features/local-source.md).
INSERT INTO source (id, pluginId, name, lang, supportsLatest) VALUES ('local', NULL, 'Local files', 'multi', 1);
`;

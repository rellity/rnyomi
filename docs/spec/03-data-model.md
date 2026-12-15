# 03 — Data Model

All persistent state lives in **one SQLite database** (`rnyomi.db`), plus files on disk for downloads, cover cache and plugin bundles. The database is the source of truth for library data. Network results are cached in memory only, unless they are written into these tables.

## Conventions
- Primary keys are `INTEGER PRIMARY KEY AUTOINCREMENT`, unless stated otherwise.
- Timestamps are `INTEGER` milliseconds since the Unix epoch (UTC). `0` means "never/unknown".
- Booleans are `INTEGER` 0/1.
- JSON columns are `TEXT` holding valid JSON. They are validated on write.
- Foreign keys are on (`PRAGMA foreign_keys = ON`). WAL mode is on.
- **DAT-01** The database MUST be opened in WAL mode with foreign keys enforced, and every write that touches more than one row MUST run inside a transaction.

## Tables

### `repo`
| Column | Type | Notes |
|---|---|---|
| id | INTEGER PK | |
| url | TEXT UNIQUE NOT NULL | Index URL, normalised (lower-case host, no trailing slash) |
| name | TEXT NOT NULL | From the index `name` field, falling back to the host |
| lastFetchedAt | INTEGER | |
| lastError | TEXT NULL | Last fetch error message |
| indexJson | TEXT NULL, `json_valid` | Last successfully parsed index (URLs already resolved), so the plugin list works offline. Added in migration 0002 |

### `plugin`
| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | Reverse-DNS plugin id from the manifest, e.g. `dev.example.mangasite` |
| repoId | INTEGER NULL → repo.id ON DELETE SET NULL | NULL for the built-in local source |
| name | TEXT NOT NULL | |
| version | TEXT NOT NULL | semver |
| apiVersion | TEXT NOT NULL | semver of the host API it targets |
| lang | TEXT NOT NULL | BCP-47, or `multi` |
| nsfw | INTEGER NOT NULL | |
| sha256 | TEXT NOT NULL | Hash of the installed bundle |
| bundlePath | TEXT NOT NULL | Absolute path in app-private storage |
| iconPath | TEXT NULL | |
| enabled | INTEGER NOT NULL DEFAULT 1 | |
| installedAt | INTEGER NOT NULL | |
| status | TEXT NOT NULL | `ok` \| `incompatible` \| `load_failed` |

### `source`
One plugin may expose several sources (for example one per language).

| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | `sourceId`: `<pluginId>/<sourceKey>`, or `local` |
| pluginId | TEXT NULL → plugin.id ON DELETE SET NULL | NULL when the plugin was uninstalled: the source is then "missing" |
| name | TEXT NOT NULL | Last known display name. Kept after uninstall |
| lang | TEXT NOT NULL | |
| baseUrl | TEXT NULL | |
| supportsLatest | INTEGER NOT NULL | |
| pinned | INTEGER NOT NULL DEFAULT 0 | Pinned in Browse |
| lastUsedAt | INTEGER NOT NULL DEFAULT 0 | Sort key for "recently used" in Browse |

- **DAT-02** Uninstalling a plugin MUST NOT delete `source`, `manga`, `chapter` or `history` rows. Affected sources keep their name and are shown as *missing*.

### `manga`
| Column | Type | Notes |
|---|---|---|
| id | INTEGER PK | |
| sourceId | TEXT NOT NULL → source.id | |
| url | TEXT NOT NULL | Source-relative key, opaque to the host |
| title | TEXT NOT NULL | |
| author | TEXT NULL | |
| artist | TEXT NULL | |
| description | TEXT NULL | |
| genres | TEXT NOT NULL DEFAULT '[]' | JSON string[] |
| status | INTEGER NOT NULL DEFAULT 0 | 0 unknown, 1 ongoing, 2 completed, 3 hiatus, 4 cancelled, 5 licensed |
| coverUrl | TEXT NULL | Remote URL, or `file://` for local |
| coverLastModified | INTEGER NOT NULL DEFAULT 0 | Busts the cover cache when it changes |
| inLibrary | INTEGER NOT NULL DEFAULT 0 | |
| dateAdded | INTEGER NOT NULL DEFAULT 0 | Set when it enters the library |
| detailsFetchedAt | INTEGER NOT NULL DEFAULT 0 | 0 means only the catalogue-level fields are known |
| lastRefreshedAt | INTEGER NOT NULL DEFAULT 0 | Last successful chapter refresh |
| readerMode | TEXT NULL | Per-series override (see reader) |
| stitchPages | INTEGER NOT NULL DEFAULT 0 | RDR-21 pages joined into one shown page; 0 = off |
| stitchOffset | INTEGER NOT NULL DEFAULT 0 | RDR-21 leading pages left on their own |
| chapterSort | TEXT NULL | JSON `{by, desc}`. NULL means the global default |
| chapterFilter | TEXT NULL | JSON `{unread?, downloaded?, bookmarked?}` |
| notes | TEXT NULL | Reserved |
| lastOpenedAt | INTEGER NOT NULL DEFAULT 0 | Last time the series was opened from browse, search or a link. Used by DAT-04. Added in migration 0003 |
| coverLocal | TEXT NULL | Persistent cover copy under `files/covers/` (DAT-10). Added in migration 0004 |

Constraints and indexes: `UNIQUE(sourceId, url)`, `INDEX(inLibrary)`, `INDEX(title COLLATE NOCASE)`.

- **DAT-03** A series is identified by `(sourceId, url)`. Opening the same series from browse, search or history MUST resolve to the same row. It is upserted, never duplicated.
- **DAT-04** Series that are not in the library and have no history and no downloads MAY be garbage-collected on app start once they are older than 7 days.

### `chapter`
| Column | Type | Notes |
|---|---|---|
| id | INTEGER PK | |
| mangaId | INTEGER NOT NULL → manga.id ON DELETE CASCADE | |
| url | TEXT NOT NULL | Opaque, source-relative |
| name | TEXT NOT NULL | |
| number | REAL NOT NULL DEFAULT -1 | -1 means unknown |
| volume | REAL NOT NULL DEFAULT -1 | |
| scanlator | TEXT NULL | |
| uploadDate | INTEGER NOT NULL DEFAULT 0 | |
| sourceOrder | INTEGER NOT NULL | 0 = first item in the plugin's list (newest by convention) |
| read | INTEGER NOT NULL DEFAULT 0 | |
| bookmark | INTEGER NOT NULL DEFAULT 0 | |
| lastPageRead | INTEGER NOT NULL DEFAULT 0 | 0-based index |
| pageCount | INTEGER NOT NULL DEFAULT 0 | 0 means unknown |
| dateFetched | INTEGER NOT NULL | When the host first saw it. Indexed (migration 0008) for the updates feed, LIB-12 |
| removedAt | INTEGER NOT NULL DEFAULT 0 | Soft removal (see the sync rule) |

Constraints and indexes: `UNIQUE(mangaId, url)`, `INDEX(mangaId, removedAt)`, `INDEX(mangaId, read)`.

### `history`
| Column | Type | Notes |
|---|---|---|
| chapterId | INTEGER PK → chapter.id ON DELETE CASCADE | One row per chapter |
| lastReadAt | INTEGER NOT NULL | |
| readDurationMs | INTEGER NOT NULL DEFAULT 0 | Cumulative for this chapter (HIS-05) |

Index: `INDEX(lastReadAt DESC)`.

### `download`
| Column | Type | Notes |
|---|---|---|
| chapterId | INTEGER PK → chapter.id ON DELETE CASCADE | |
| state | TEXT NOT NULL | `queued` \| `downloading` \| `done` \| `error` \| `paused` |
| position | INTEGER NOT NULL | Queue order |
| pagesDone | INTEGER NOT NULL DEFAULT 0 | |
| pagesTotal | INTEGER NOT NULL DEFAULT 0 | |
| error | TEXT NULL | |
| path | TEXT NULL | Final folder or `.cbz` path when `done` |
| bytes | INTEGER NOT NULL DEFAULT 0 | |
| createdAt | INTEGER NOT NULL | |
| completedAt | INTEGER NOT NULL DEFAULT 0 | |

- **DAT-05** On startup, the download index MUST be reconciled with the file system. Rows marked `done` whose files are missing are deleted. Chapter folders or archives found under the download root that match a known chapter and have a valid completion marker are inserted as `done`.

### `source_pref`
| Column | Type | Notes |
|---|---|---|
| sourceId | TEXT → source.id ON DELETE CASCADE | |
| key | TEXT | |
| value | TEXT | JSON-encoded |

PK `(sourceId, key)`. This is the backing store for the plugin `prefs` host API.

### `setting`
| Column | Type | Notes |
|---|---|---|
| key | TEXT PK | Keys are listed in [settings.md](05-features/settings.md) |
| value | TEXT | JSON-encoded |

### `category` (LIB-14, migration 9)
| Column | Type | Notes |
|---|---|---|
| id | INTEGER PK AUTOINCREMENT | |
| name | TEXT NOT NULL | Unique, case-insensitive (`category_name` index). Trimmed; spaces collapsed |
| position | INTEGER NOT NULL | Display order |
| sort | TEXT NULL | JSON `{by, desc}`; overrides `library.sort` on this category's tab |

### `manga_category` (LIB-14, migration 9)
| Column | Type | Notes |
|---|---|---|
| mangaId | INTEGER NOT NULL → manga.id ON DELETE CASCADE | PK with categoryId |
| categoryId | INTEGER NOT NULL → category.id ON DELETE CASCADE | Indexed |

A series in no category is in "Default". Deleting a category leaves its series in the library.

### `schema_meta`
Holds the single row `version INTEGER`. It is used by the migration runner.

## Chapter sync rule
This rule runs whenever a chapter list is fetched from a source: on first open of a series, on pull-to-refresh, and on library refresh.

- **DAT-06** Given the plugin's ordered list `L` and the stored chapters `S` (keyed by `url`), the host MUST do the following in one transaction:
  1. For each item `L[i]`: if a matching url exists in `S`, update `name`, `number`, `volume`, `scanlator`, `uploadDate` and `sourceOrder = i`, and clear `removedAt`. Otherwise insert it with `dateFetched = now` and `read = 0`.
  2. **Number fallback.** If the plugin gives no number, parse one from `name` using the documented regex set (for example `ch(apter)?\.?\s*(\d+(\.\d+)?)`). If that fails, leave it as -1.
  3. For each `s` in `S` that is not in `L`: set `removedAt = now`. Do **not** delete it if it has a download or a history row. Otherwise it MAY be hard-deleted.
  4. Never change `read`, `bookmark`, `lastPageRead` or history for chapters that already exist.
  5. Return `{added: ChapterId[], updated: n, removed: n}`. The UI uses `added` for the "N new chapters" toast.
- **DAT-07** **Read-state carry-over.** When a new chapter is inserted with the same `number` (> -1) as a soft-removed chapter that was read, the new chapter MUST inherit `read = 1`. This covers sources that rename their URLs.

## Migrations
- **DAT-08** The schema is versioned with an integer in `schema_meta`. Migrations are forward-only SQL, one module per migration (`src/data/db/migrations/NNNN_description.ts`, exporting the SQL text so Metro can bundle it without a loader), applied in a single transaction at startup before any UI reads data. A failed migration MUST abort startup and show a recovery screen with "Export database" (copies the DB to a folder the user picks, such as Downloads) and "Report" (copies the error details to the clipboard; nothing is sent off-device). It MUST NOT silently wipe data.

## File-system layout
App-private storage (`files/`):
```
files/
  plugins/<pluginId>/<version>/bundle.js
  plugins/<pluginId>/icon.png
  covers/<sha1(sourceId+url)>.<ext>     # covers for library series, persistent
cache/
  images/                                # page and cover HTTP cache (LRU, size-capped)
```
Download root: either app-specific external storage (default) or a user-picked SAF tree (see [downloads.md](05-features/downloads.md)):
```
<root>/rnyomi/downloads/<sourceName>/<seriesTitle>/<chapterDir>/
      001.jpg 002.jpg … .complete
<root>/rnyomi/downloads/<sourceName>/<seriesTitle>/<chapterDir>.cbz
<root>/rnyomi/local/                     # local-source scan root (see local-source.md)
```
- **DAT-09** Path segments MUST be sanitised. Replace `/ \ : * ? " < > |` and control characters with `_`, trim dots and spaces, cap each segment at 120 UTF-8 bytes, and make chapter dirs unique by appending `_<chapterId>` when names collide. The `chapterDir` format is `<scanlator>_<chapterName>` when there is a scanlator, otherwise `<chapterName>`.
- **DAT-10** Library covers MUST be copied into persistent `files/covers/` when a series is added to the library, so they still show offline after the image cache is evicted.

### Reading-time totals (HIS-05, migration 5)
- `manga.readDurationMs INTEGER NOT NULL DEFAULT 0`: lifetime reading time in the series. It is not reduced when history is removed.
- `read_total (id INTEGER PRIMARY KEY CHECK (id = 1), ms INTEGER NOT NULL DEFAULT 0)`: a single row holding lifetime reading time across all series.
- Both are backfilled from `history` when the migration runs, and `addReadDuration` updates history, series and total in one transaction.

# 08 — Acceptance Criteria & Test Strategy

## Test levels
| Code | Level | Tooling |
|---|---|---|
| **U** | Unit (pure TS: domain, data with in-memory SQLite) | Jest |
| **C** | Component (screen with mocked gateway) | Jest + RN Testing Library |
| **N** | Native module tests | JUnit/Robolectric (Kotlin), GoogleTest (QuickJS bindings) |
| **P** | Plugin contract (sample plugin vs. recorded mock server) | `rnyomi-plugin-test` + on-device instrumented run |
| **E** | End-to-end on emulator | Maestro flows against a local mock source server |
| **F** | Performance | Macrobenchmark / Perfetto traces on the reference device |
| **M** | Manual (scripted checklist) | QA run sheet |

**Fixtures:** `mock-source` (a tiny HTTP server serving a fictional catalogue with 3 series, 5,000 chapters, scrambled images, a challenge page and paging), `seed-large.db` (2,000 series and 500k chapters), and a `local/` folder fixture with archives and folders.

Each row: **ID — criterion (Given / When / Then, condensed) — levels.**

## Mihon extensions
| ID | Criterion | Levels |
|---|---|---|
| MHN-01 | repo.json → index_v2, a gzipped protobuf store, a JSON store and a legacy index.min.json all list `mihon:<pkg>` plugins with versions, languages, NSFW and source ids; an rnyomi index is still parsed as before | U |
| MHN-02 | Install passes the repo's signing key and package to the native host and persists the plugin and its sources only on success; native failure codes map to install errors; uninstall removes the APK; startup marks unloadable extensions failed | U, N, M |
| MHN-03 | Popular/latest/search/details/chapters/pages go to the native host by source id and map results; native error codes become SourceError codes | U |
| MHN-04 | Mihon filters map to rnyomi filters and values round-trip to native states by path | U |
| MHN-05 | Pages and covers are fetched natively and read from file:// URIs by the reader and downloader | U, M |
| MHN-06 | A keiyoushi extension (e.g. an English source) installs, browses, opens details, lists chapters and reads pages on a device; the release APK keeps the host classes | M |
| MHN-07 | Settings are mapped (switch, list, multi, text; others skipped) with their values; changes go to the extension, a refused change keeps the old value; the screen edits multi-select lists and notes restarts. Device: a keiyoushi extension's settings change its behaviour after restart | U, C, M |
| MHN-08 | Without the native module, Mihon listings show as incompatible and install fails with "not supported in this build" | U |
| MHN-09 | Every extension installed on the device loads without a trust step and links to a repo listing it; uninstall opens Android's dialog and the row goes once the app is gone | U, M |

## Data model
| ID | Criterion | Levels |
|---|---|---|
| DAT-01 | DB opens with `journal_mode=wal`, `foreign_keys=1`; a bulk write that fails part-way leaves no partial rows | U |
| DAT-02 | Uninstalling a plugin keeps its library series, chapters and history; they show as "missing source" | U, E |
| DAT-03 | Opening the same `(sourceId,url)` from browse, global search and history yields one `manga.id` | U |
| DAT-04 | Non-library series with no history or downloads and older than 7 d are removed at startup; others remain | U |
| DAT-05 | Deleting a downloaded folder externally → row removed at startup; copying a valid folder in → row added | N, U |
| DAT-06 | Sync of L over S: new chapters inserted, changed ones updated, missing ones soft-removed (kept if downloaded or in history), read state untouched, `added` ids returned | U |
| DAT-07 | Source re-URLs a read chapter with the same number → the new row is `read=1` | U |
| DAT-08 | A failing migration shows the recovery screen; DB file unchanged; *Export database* produces a copy | U, E |
| DAT-09 | Names with reserved chars, 300-byte titles and colliding chapter names produce valid, unique, ≤ 120-byte segments | U |
| DAT-10 | Adding to the library writes `files/covers/…`; the cover still shows offline after clearing the image cache | E |

## Plugin system
| ID | Criterion | Levels |
|---|---|---|
| PLG-01 | `http://` repo rejected in release; index > 2 MB rejected | U |
| PLG-02 | First add shows the warning once; invalid JSON or schema → validation message, repo not saved | C |
| PLG-03 | Same plugin id in two repos → listed once, updates only from the install repo | U |
| PLG-04 | Hash mismatch, `meta().id` mismatch or a load error → nothing persisted, reason shown | P, U |
| PLG-05 | Newer semver offered as an update; a failed update leaves the old version working | P |
| PLG-06 | `apiVersion` 2.0.0 → "Incompatible", sources hidden, data kept | U |
| PLG-07 | Uninstall removes the bundle, plugin row and prefs; `source.pluginId` NULL | U |
| PLG-08 | NSFW plugins hidden until `browse.showNsfw` is on | C |
| PLG-09 | Items with a missing title dropped, others shown; an invalid top-level shape → `PARSE` | P, U |
| PLG-10 | Details merge: undefined keeps the stored value, empty clears it | U |
| PLG-11 | Duplicate chapter urls → first kept; `sourceOrder` follows list order | U |
| PLG-12 | Filter sheet renders all filter types; search receives all keyed values including defaults | C, P |
| PLG-13 | Pref change persists and recreates the source; plugin reads the new value | P |
| PLG-14 | Plugin probing `fetch`, `require`, `globalThis` of the host, or another plugin's globals finds nothing | N, P |
| PLG-15 | `while(true){}` → `TIMEOUT` ≤ 10 s CPU; 100 MB allocation → `OUT_OF_MEMORY`; app stays responsive | N, P |
| PLG-16 | Calls are serialised per context; cancelling rejects in-flight HTTP; idle context disposed after 5 min | N |
| PLG-17 | Requests to `127.0.0.1`, `10.x`, `192.168.x`, `fd00::/8` refused in release | N |
| PLG-18 | Cookie set in WebView is sent by a plugin request; source headers merged under per-request headers | N, E |
| PLG-19 | 50 parallel calls are queued to ≤ 4 concurrent and ≤ 10/s; a stricter plugin limit is honoured | N |
| PLG-20 | 404 returned as a response object; DNS failure → `NETWORK`; 25 MB body → `TOO_LARGE` | N |
| PLG-21 | Challenge pages detected; a challenge cleared in the hidden WebView repeats the request with the solving `User-Agent`; attempts shared per host, time out into `CHALLENGE` with a cooldown, skipped without a UI; *Open in WebView* then coming back retries. Device: mock challenge page → completion → original action succeeds | U, C, E |
| PLG-22 | Selector suite (L3 + `:contains`, `:has`) passes; 1 MB HTML parses in ≤ 150 ms | N, F |
| PLG-23 | Crypto matches published test vectors (MD5, SHA, HMAC, AES-CBC/CTR/GCM) | N |
| PLG-24 | Tile, XOR and AES transforms render the original image; the downloaded file is descrambled | N, E |
| PLG-25 | Each error code shows its mapped localised message; plugin message only under Details/logs | C |
| PLG-26 | A plugin using an optional method absent in the host still loads; feature detection works | P |
| PLG-27 | Default repo added once without network, fetched on refresh, not re-added; the old in-app repo migrates to it | N |

## Architecture
| ID | Criterion | Levels |
|---|---|---|
| ARC-01 | Lint fails on `domain/` importing `react-native` or on `features/` importing `data/` | U (lint test) |
| ARC-02 | Feature tests run against a fake `SourceGateway` only; local and plugin sources go through the same interface | U |
| ARC-03 | No JS-thread task > 8 ms during library scroll, catalogue load and reader page turns (Perfetto) | F |
| ARC-04 | A 720×20000 px page renders sharp at 1× and 3× zoom without OOM | N, M |
| ARC-05 | Each data screen has loading, content, empty and error states (snapshot tests); offline shows the hint | C |
| ARC-06 | Sharing a mock series URL opens its details; an unknown URL shows "No installed source recognises this link" | E |

## Library
| ID | Criterion | Levels |
|---|---|---|
| LIB-01 | Sort, filter and display survive an app restart | E |
| LIB-02 | Equal sort keys → order by title then id, stable across refreshes | U |
| LIB-03 | Downloaded=include & Unread=exclude & sources {A,B} returns the correct set | U |
| LIB-04 | "naruto" matches "Narutó"; `genre:Action` matches the tag exactly; scroll restored after clear | C |
| LIB-05 | Remove keeps chapters, history and read state; downloads deleted only when the box is ticked | U, E |
| LIB-06 | Mark 500 series read → one transaction, UI updated ≤ 500 ms | U, F |
| LIB-07 | Reading a chapter to the end decrements the unread badge when returning to the library | E |
| LIB-08 | Refresh skips missing, disabled and (by setting) completed series | U |
| LIB-09 | Refresh shows progress in-app and in a notification; *Cancel* stops it; it survives backgrounding | E, M |
| LIB-10 | Summary snackbar counts are correct; failures listed; auto-download queues new chapters when on | E |
| LIB-11 | Settings schedule, reschedule and cancel the periodic job; a run refreshes and notifies only about new chapters; off cancels a stale job. Device: the job fires in the background with its constraints | U, M |
| LIB-12 | Only chapters found after joining the library, newest first, by day; tap opens the reader, long press toggles read, download queues; refresh adds new chapters; empty state | C |
| LIB-13 | Migration carries read state, bookmarks, progress, history, reading time and settings by number; copy keeps the original; switches off leave state behind; a failed fetch changes nothing; the screen searches other sources, migrates and opens the new series | U, C |
| LIB-14 | Create, rename, reorder and delete with unique names; library filtered by category with Default for none; counts; tabs; per-category sort leaves library.sort; picker sets categories for selected series and on add; migration keeps categories | U, C |
| TRN-01 | Turning translation on per series requests the page and the next pages; the chip shows progress, errors with Retry, and a missing key | C |
| TRN-02 | Requests batch pages with series, glossary, summary and recent dialogue; replies are read into regions; the glossary merges and the summary updates | U |
| TRN-03 | Claude's resized size follows the documented rule; boxes are scaled back and clamped; JPEG/PNG/GIF/WebP sizes are read from headers | U |
| TRN-04 | Text fits its box; the overlay sits where the image is drawn for each fit mode | U, C |
| TRN-05 | Claude and OpenAI-compatible requests have the documented shape; HTTP errors map to reasons; keys go to the secure store and are checked | U, C |
| TRN-06 | Translations are stored per page and language and reused; failures wait for Retry; a rejected key stops the queue | U |

## Browse
| ID | Criterion | Levels |
|---|---|---|
| BRW-01 | Disabled, incompatible and uninstalled plugin sources absent from the Sources tab | C |
| BRW-02 | Tab badge equals the number of plugins with updates | C |
| BRW-03 | Infinite scroll loads page 2 near the end; duplicates skipped; page-2 error shows a footer retry only | E |
| BRW-04 | In-library items badged and dimmed; long-press toggles with Undo | C, E |
| BRW-05 | Query/filters reset to page 1 in search mode; clearing returns to Popular | C |
| BRW-06 | Changing the query mid-search cancels prior calls; no stale results appear | P, C |
| BRW-07 | Global search result matching a library series shows the badge | C |

## Series details
| ID | Criterion | Levels |
|---|---|---|
| DET-01 | Per-series sort overrides global; NULL falls back; *Set as default* writes global | U, C |
| DET-02 | *Mark previous as read* uses reading order regardless of display sort | U |
| DET-03 | First open auto-fetches; stale library series auto-refresh per setting; otherwise no fetch | U, E |
| DET-04 | Refresh failure keeps content and shows the banner; with no data → full-screen error | C |
| DET-05 | FAB shows Start / Resume ch. X / Read again correctly for the fixture progress states | U |
| DET-06 | Add sets `dateAdded`, copies the cover, refreshes if never fetched; duplicate-title hint shown | U, C |

## Reader
| ID | Criterion | Levels |
|---|---|---|
| RDR-01 | Per-series mode overrides the default; *Reset* clears it | U, E |
| RDR-02 | Switching mode on page 7 keeps page 7 | E |
| RDR-03 | Overlay hides on page turn; content does not shift | C, M |
| RDR-04 | Webtoon next/prev scrolls 75 % of the viewport | C |
| RDR-05 | Zoomed paged image pans to its edge before a page change | M, E |
| RDR-06 | Changing background, scale or filters applies live without reloading images | M |
| RDR-07 | Airplane mode: a downloaded chapter opens and reads fully | E |
| RDR-08 | Preload window matches the setting; memory released outside the window | N, F |
| RDR-09 | One failing page shows retry while the others load | E |
| RDR-10 | Format sniffing; animated GIF and WebP detected and marked by the pipeline; animated pages skip crop, analysis and slicing. Device: animated pages play | U, C, M |
| RDR-11 | Kill the process on page 12 → reopening resumes at page 12 (±1) | E |
| RDR-12 | Reaching the last page marks it read; delete-after-read deletes only after leaving the chapter | E, U |
| RDR-13 | Opening writes history; duration accumulates; incognito writes nothing | U, E |
| RDR-14 | Transition page shows the next chapter, a gap warning, and the "no next chapter" case, without download state or hints | C |
| RDR-15 | Swiping past the end transition opens the next chapter at page 1, past the start transition the previous one at its last page; the neighbour's page is shown there first; no button; webtoon switches when the next chapter reaches the top; settling alone doesn't switch; nothing past the last chapter | C, E |
| RDR-16 | Next chapter's page list is resolved before the end; failure shows on the transition page only | E |
| RDR-17 | Skip-read and skip-filtered honoured; duplicate numbers prefer the current scanlator | U |
| RDR-18 | Reader opens a downloaded chapter of an uninstalled-plugin series | E |
| RDR-19 | Unread chapter with progress opens at `lastPageRead`; others at page 0 | U |
| RDR-20 | *Continue reading* from library, history and FAB opens the same chapter | E |
| RDR-21 | Stitch N joins every N pages into one page, numbered and counted as one | U |

## Downloads
| ID | Criterion | Levels |
|---|---|---|
| DL-01 | Enqueuing a queued or done chapter is a no-op; an error row re-queues | U |
| DL-02 | Downloads continue with the app backgrounded and the screen off; notification actions work | E, M |
| DL-03 | Concurrency limits observed in mock server logs | N |
| DL-04 | Downloaded folder has correctly numbered, sniffed-extension files, ComicInfo.xml, and a `.complete` marker; CBZ variant is valid | N, E |
| DL-05 | Killing the network on page 5 of 10 → state `error`/`queued`, never `done`; retry finishes using the existing pages | N, E |
| DL-06 | Free space < 100 MB pauses with the "Storage almost full" notification | N, M |
| DL-07 | Network drop → re-queued; auto-resume ≤ 10 s after reconnect | N, E |
| DL-08 | Cancel removes temp files and the row | U, N |
| DL-09 | Delete-after-read *secondLast* keeps one chapter behind; bookmarked kept | U |

## History
| ID | Criterion | Levels |
|---|---|---|
| HIS-01 | One row per series with its latest chapter; correct day grouping across a midnight boundary | U, C |
| HIS-02 | *Resume* opens the right chapter for unread, read and no-next cases | U, E |
| HIS-03 | Clearing history leaves read flags and progress intact | U |
| HIS-04 | Rows remain for non-library and missing-source series; *Resume* only works when downloaded | U, C |
| HIS-05 | Time shows per chapter, per series and overall; clearing history keeps series and overall totals | U, C |

## Local source
| ID | Criterion | Levels |
|---|---|---|
| LOC-01 | Fixture: cbz, zip and folders recognised; rar/7z/pdf listed as unsupported | N, U |
| LOC-02 | `1,2,10,__MACOSX/x,.hidden` → order `1,2,10`, junk excluded | U |
| LOC-03 | Metadata precedence and chapter number parsing per fixture | U |
| LOC-04 | 1,000 series / 20,000 chapters scanned in ≤ 10 s; second scan incremental | F |
| LOC-05 | Archive pages read without extraction (no temp files); counts as downloaded | N, E |

## Settings
| ID | Criterion | Levels |
|---|---|---|
| SET-01 | Every key used in code exists in the registry (static check); invalid values rejected | U |
| SET-02 | Changing a setting re-renders subscribers within one frame | C |
| SET-03 | Section reset restores defaults after confirmation | C |
| SET-04 | JS errors reach the device log; the Logs screen shows crash, app and Android logs, copies all and clears | U, C |
| SET-05 | Version comparison; the GitHub release is parsed (APK asset, no release, errors); About offers a newer release and opens its APK; the launch check runs only with `app.checkUpdates` on | U, C |
| SET-06 | Install downloads with progress and opens the system installer; a second tap reinstalls without downloading; failures retry; no APK asset falls back to the browser. Device: the system installer updates rnyomi in place | U, C, M |
| SET-07 | Locks on start and after the delay in the background; prompt on lock, Unlock retries; turning on needs and confirms a screen lock. Device: biometric and PIN fallback unlock | U, C, M |

## Non-functional
| ID | Criterion | Levels |
|---|---|---|
| NFR-01 | Cold start budget | F |
| NFR-02 | Library scroll budget | F |
| NFR-03 | Downloaded chapter open budget | F |
| NFR-04 | Page turn budget | F |
| NFR-05 | Large chapter list budget | F |
| NFR-06 | Reader memory and leak budget | F |
| NFR-07 | Sandbox call and context budget | F, N |
| NFR-08 | DB query budget on `seed-large.db` | F |
| NFR-09 | APK size check in CI | U (CI script) |
| NFR-10 | Process-death tests for progress, library and downloads | E |
| NFR-11 | Beta crash-free rate from exported logs | M |
| NFR-12 | Misbehaving-plugin suite does not crash or freeze the app | P, E |
| NFR-13 | Airplane-mode walkthrough of all offline features | E |
| NFR-14 | Accessibility scanner clean; TalkBack walkthrough; 200 % font | M, C |
| NFR-15 | Pseudo-locale and Arabic run; no hard-coded strings (lint) | C, M |
| NFR-16 | QuickJS fuzz job runs nightly without crashes | N |
| NFR-17 | Repo TLS enforced; insecure-source indicator shown | U, C |
| NFR-18 | Secret prefs encrypted at rest (inspect DB) | N |
| NFR-19 | WebView config asserts (no bridge, no file access) | N |
| NFR-20 | Network capture of a full E2E run shows only mock-source/repo hosts | E |
| NFR-21 | Incognito plus secure screen blocks screenshots | M |
| NFR-22 | NSFW covers never requested when hidden (network capture) | E |
| NFR-23 | Coverage gate and ID-to-test mapping report in CI | U (CI script) |
| NFR-24 | Provenance check fails on a vendored file without a header, or with an upstream missing from NOTICE | U (CI script) |

## Traceability
A CI script (`tools/trace-ids.ts`) parses every `**XXX-NN**` definition in the spec and every `@req XXX-NN` tag in test files, then fails if:
1. an ID defined in the spec is missing from this document, or the reverse, or
2. an ID has no test tag and is not marked **M** here.

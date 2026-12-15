# Library

## Purpose
The library is the home screen. It holds the series the user has saved and shows at a glance what has unread chapters.

## User stories
- As a reader, I see all my saved series with their covers, so I can pick one to continue.
- I can see how many unread (and downloaded) chapters each series has.
- I can search, sort and filter my library.
- I can pull to refresh and check every saved series for new chapters.
- I can select several series and remove them, mark them read, or download their unread chapters.
- I can start reading the next unread chapter straight from the grid.

## Screen: Library (tab)
**Top bar:** title "Library" with the series count, a search action, a filter/sort/display action (opens the *Library sheet*) and an overflow menu (*Refresh library*, *Open random series*).

**Body:** a FlashList in the current display mode:
| Mode | Layout |
|---|---|
| Compact grid (default) | Cover with the title overlaid at the bottom over a gradient |
| Comfortable grid | Cover with the title below (2 lines max) |
| Cover-only grid | Cover only |
| List | 56 dp cover thumbnail, title, source name |

The number of grid columns is set per orientation (*Auto*, or 2–10). Auto targets roughly 120 dp per column.

**Badges** on each item (top-left, each one can be switched off): unread count (accent), downloaded count (secondary), *Local* label for the local source, and source-language code (off by default). A **Continue reading** button (bottom-right, can be switched off) opens the next chapter to read directly ([reader.md](reader.md) RDR-20 defines "next chapter").

### States
- **Loading:** skeleton grid, shown only on the very first DB read.
- **Empty (no series):** illustration, the text "Your library is empty", and the button *Browse sources*.
- **Empty (filters hide everything):** the text "No series match your filters" and the button *Clear filters*.
- **Search no-match:** "No results for '<q>'".
- Errors from refresh never replace the grid. See the refresh section below.

## Library sheet (bottom sheet with 3 tabs)
**Filter** (tri-state: ignore / include / exclude): *Downloaded*, *Unread*, *Started* (some progress), *Bookmarked*, *Completed* (status = completed). A per-source filter is a multi-select list of sources that appear in the library.

**Sort** (each field asc/desc): Alphabetical (default, asc), Total chapters, Unread count, Last read, Latest chapter (most recent `dateFetched` of non-removed chapters), Date added.

**Display:** display mode, grid columns (portrait and landscape), the badge toggles, the *Continue reading* button toggle, and *Show series count in title*.

- **LIB-01** Filter, sort and display choices MUST persist across restarts (settings keys `library.*`).
- **LIB-02** Sorting MUST be stable, with ties broken by title (case-insensitive, locale collation) and then `manga.id`.
- **LIB-03** Filters combine with AND across different filters. Within the source multi-select they combine with OR. *Exclude* inverts a tri-state.

## Search
- **LIB-04** The search box filters the library in place as the user types (debounced 150 ms). It matches case-insensitively and ignores diacritics against title, author, artist, genres (exact tag match when the query is written `genre:<name>`) and source name. Clearing the search restores the previous scroll position.

## Selection
Long-press an item to enter selection mode. Tapping then toggles items. The top bar shows the count and *Select all* / *Invert selection*. Bottom actions:
- *Mark as read* / *Mark as unread*: applies to all non-removed chapters.
- *Download*: submenu *Next 1 / 5 / 10 unread*, *All unread*.
- *Delete downloads*.
- *Remove from library*: confirmation dialog with an optional checkbox "Also delete downloaded chapters".

- **LIB-05** Removing a series from the library MUST set `inLibrary = 0` and keep its chapters, read state and history. Downloads are deleted only when the user ticks the checkbox.
- **LIB-06** Bulk actions on N series MUST run in a single DB transaction, and the result must show in the UI within 500 ms for N ≤ 500.

## Unread & download counts
- **LIB-07** Unread count = chapters where `read = 0 AND removedAt = 0`. Downloaded count = chapters with `download.state = 'done'`. Both MUST stay live (ARC reactivity), so reading a chapter in the reader updates the badge when the user returns.

## Refresh (manual, v1)
Triggered by pull-to-refresh or the overflow menu *Refresh library*.
- **LIB-08** A refresh runs `refreshLibrary()` over all library series whose source is installed, enabled and not missing. Series with `status = completed` are skipped when the setting `library.refresh.skipCompleted` is on (default **on**). It runs with ARC-03 concurrency.
- **LIB-09** While the refresh runs, a progress indicator shows `n / total`, together with an Android notification ("Checking for new chapters: n/total") that has a *Cancel* action. The refresh keeps going if the user leaves the screen. It runs inside the downloader foreground service process, so it survives the app being backgrounded for up to 10 minutes.
- **LIB-10** When it finishes, a snackbar shows "N new chapters in M series" (or "No new chapters") with a *View* action that opens a sheet listing the affected series. Failures are summarised ("3 series failed") with *Details*, which lists the series, source and error code. If enabled (`downloads.autoDownloadNew`, default off), new chapters are queued for download.
- **LIB-11** *Scheduled refresh.* With `library.autoRefresh` set to an interval (off by default), Android runs the library refresh periodically in the background as a JobScheduler job that survives reboots. The system picks the exact time within each period. The job runs only on Wi-Fi when `library.autoRefresh.wifiOnly` is on (the default), only while charging when `library.autoRefresh.charging` is on, and never on low battery. It runs the same refresh as LIB-08, including auto-download (LIB-10). When it finds new chapters it posts one notification ("N new chapters" and the series, on the *Library updates* channel) that opens the app. Changing the settings reschedules the job, and turning the interval off cancels it. A run that the system cuts short (about 10 minutes) continues at the next run.
- **LIB-12** *Updates tab* (between Library and Browse) lists chapters of library series that were found after the series joined the library (`chapter.dateFetched > manga.dateAdded`), so the chapters fetched when a series is added are not shown. Removed chapters are left out too. The newest are first, grouped under day headers (Today, Yesterday, weekday, date), with the series cover and title, the chapter number and name, and a download button that shows the download state. Read chapters are dimmed. Tapping a row opens the chapter in the reader, tapping the cover opens the series, and a long press toggles read. Pull to refresh, or the header button, runs the library refresh (LIB-08) and shows its progress, with a *Cancel* button while it runs. The list loads 100 rows at a time.
- **LIB-13** *Source migration.* A library series (not from the local source) has a *Migrate* action on its details screen. It opens a screen that searches every other available source for the series' title (editable), grouped by source like global search. Picking a result opens a sheet with two switches, both on by default. *Read chapters and history* matches chapters by number (> -1). It carries over read state, bookmarks, the page reached in unread chapters, history entries with their reading time, and the series' total reading time. *Series settings* carries over the reading mode, chapter sort and filter, page stitching, notes and categories (LIB-14). The sheet has two actions. *Migrate* adds the new series to the library and removes the original from it. *Copy* adds the new series and keeps both. The target's details and chapters are fetched first, and if that fails nothing changes and the sheet shows the error. Chapters fetched for the target count as its back catalogue, not as updates (LIB-12). Downloads stay with the original. On success, the new series' details screen replaces the migration screen.
- **LIB-14** *Categories.* Users create, rename, reorder (up and down) and delete library categories under More → Categories, which can also be opened from the library sheet's Display tab and the category picker. Names are unique, ignoring case. A series can be in any number of categories, set from the *Categories* tile on its details screen or for selected series from the library's selection bar. Adding a series to the library opens the picker when categories exist. Once any category exists, the library shows a tab per category in order. Before them comes a *Default* tab for series in none, shown only while there are such series. Counts appear on the tabs when `library.showCount` is on. Each category's tab can have its own sort: the Sort tab of the library sheet edits the active category's sort, and the *Default* tab uses `library.sort`. Filters and display settings are shared. Searching looks across every category and hides the tabs. Migration with series settings (LIB-13) copies the series' categories. Deleting a category keeps its series in the library.
- Refreshing one series (pull-to-refresh on its details page) uses the same use case.

## Opening
- Tap → series details. Tapping the *Continue reading* button → reader.
- *Open random series* → details of a random series that passes the current filters.

## Data touched
`manga` (inLibrary, sort fields), `chapter` (read, counts), `download`, `setting`.

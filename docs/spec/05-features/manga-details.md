# Series Details

## Purpose
This page shows one series: its metadata, library status and full chapter list. It is the jumping-off point for reading and downloading.

## User stories
- I can see the cover, title, author, status, genres and description.
- I can add the series to my library, or remove it.
- I can see every chapter, which ones I've read, and which are downloaded.
- I can resume where I left off with one tap.
- I can mark chapters read or unread, bookmark them, download them or delete their downloads, alone or in bulk.
- I can sort and filter the chapter list for this series.

## Layout (one scrollable list)
1. **Header:** blurred cover backdrop; cover (tap → full-screen cover viewer with *Save* and *Share*); title (long-press copies it); author · artist; status icon and label; source name (tap → that source's catalogue); a *Missing source* warning chip when the source's plugin is gone (DAT-02).
2. **Action row:** *Add to library* / *In library* (toggle); *WebView* (opens `getWebUrl`, or is hidden); *Share* (web URL).
3. **Description:** collapsed to 3 lines with *More*/*Less*. Genre chips sit below it. Tapping a chip runs a global library search `genre:<name>` (LIB-04). Long-pressing a chip searches this source for that genre.
4. **Chapter header:** "N chapters", plus a filter/sort button that opens the chapter sheet.
5. **Chapter rows** (see below).

**Floating action button:** *Start* / *Resume* / *Read again*, depending on progress (DET-05).

## Chapter row
Shows the name (dimmed when read), a bookmark icon if bookmarked, a subtitle with the upload date (relative when under 7 days), scanlator, and "Page X" when `0 < lastPageRead < pageCount-1` and unread, plus a trailing download control:
`not downloaded` (download icon) → `queued` (hourglass) → `downloading` (ring with progress) → `done` (filled check) → `error` (warning icon; tap to retry).

- Tap → reader at that chapter (RDR-19 sets the start page).
- Long-press → selection mode. Selection actions are bookmark/unbookmark, mark read/unread, *Mark previous as read*, download and delete download. *Select range* selects all rows between two long-pressed rows.
- Swipe actions (each configurable; defaults: swipe right = toggle read, swipe left = toggle bookmark).
- Chapters where `removedAt > 0` are listed at the end, under "No longer on source", shown at reduced opacity. They can still be read if downloaded.

## Chapter sheet (per series, saved in `manga.chapterSort` / `chapterFilter`)
- **Filter:** Unread, Downloaded, Bookmarked (tri-state each).
- **Sort:** By source order (default), By chapter number, By upload date. Ascending/descending.
- **Display:** *Show chapter name* or *Show chapter number* only.
- *Set as default for all series*: writes the current settings into the global `details.chapterSort` / `details.chapterFilter`.

- **DET-01** Per-series sort and filter settings override the global defaults. NULL means "use global".
- **DET-02** *Mark previous as read* MUST mark every chapter that comes before the selected one in **reading order**, which is ascending chapter number with `sourceOrder` as the fallback. It does not depend on the current display sort.

## Loading & refresh
- **DET-03** Opening a series MUST render straight away from the DB (title and cover come from the `MangaRef` at least). If `detailsFetchedAt = 0`, or the series has no chapters, the host fetches details and chapters automatically (`refreshSeries`). Otherwise it fetches only on pull-to-refresh. When a series is opened from the library, the host also refreshes automatically if `lastRefreshedAt` is older than the setting `details.autoRefreshHours` (default 12 h; 0 turns it off).
- **DET-04** A failed refresh MUST keep the existing content visible and show an inline error banner above the chapter list, using the PLG-25 message, *Retry* and *Open in WebView*. A full-screen error appears only when there is no stored data at all.
- A successful refresh that adds chapters shows "N new chapters" as a snackbar.

## Resume logic
- **DET-05** Reading order is ascending chapter number, with ascending `sourceOrder` reversed as the tiebreak (oldest first). It excludes removed chapters unless they are downloaded. The FAB label is:
  - **Start**: no chapter has `read = 1` or `lastPageRead > 0`. Opens the first chapter.
  - **Resume ch. X**: some progress exists. Opens the first chapter in reading order that is not read and either has `lastPageRead > 0` or follows the last read chapter.
  - **Read again**: every chapter is read. Opens the first chapter.

## Library toggle
- **DET-06** Adding a series to the library sets `inLibrary = 1` and `dateAdded = now`, copies the cover (DAT-10) and, if details have never been fetched, starts a refresh. Removing it shows a confirmation only when it has downloads (LIB-05 dialog).
- Adding a series that has the same title (case-insensitive) as another series already in the library, from a different source, shows a non-blocking hint: "You already have '<title>' from <source>". The add still goes ahead.

## Data touched
`manga`, `chapter`, `download`, `history`, `setting`.

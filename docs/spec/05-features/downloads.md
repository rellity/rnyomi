# Downloads

## Purpose
Save chapters to the device for offline reading, using a reliable background queue.

## User stories
- I can download single chapters, ranges, or "next N unread", from the details page or the library.
- Downloads continue when I leave the app, and I can see progress in a notification.
- I can pause, resume, reorder and cancel downloads.
- Failed downloads retry on their own where it makes sense, and I can retry them by hand.
- I can choose where downloads are stored, and whether they are saved as CBZ archives.
- Downloaded chapters can be deleted automatically once read.

## Queue model
- A chapter is queued by inserting `download(state='queued', position=max+1)`.
- **DL-01** Queuing a chapter that already has a download row with state `queued`, `downloading` or `done` is a no-op. A row in state `error` is reset to `queued`.
- **DL-02** The downloader runs in the native **foreground service** (ARC stack) with an ongoing notification: "Downloading <series> – <chapter> (n/total pages) · k in queue", with actions *Pause* and *Cancel all*. The service stops when the queue is empty or paused.
- **DL-03** Concurrency: at most `downloads.concurrentSources` sources in parallel (default **2**, range 1–5). Within one source, **1 chapter at a time**, with up to `downloads.pagesPerChapter` pages in parallel (default **3**, range 1–6). This applies on top of PLG-19 rate limits.
- Chapters are processed in `position` order. A source that is waiting on its rate limit does not block other sources.

## Per-chapter algorithm
**DL-04** For each chapter:
1. Resolve the page list: `getPages` on the plugin, running in the downloader's own plugin context (same sandbox rules, separate from the UI context).
2. Create the temp dir `<chapterDir>_tmp/`.
3. For each page: resolve it if lazy (`resolvePage`), request it with the image request headers, apply the transform (PLG-24), check that the bytes decode as an image (header sniff plus decoding the bounds), and write `NNN.<ext>`. `NNN` is the 1-based index, zero-padded to 3 digits (4 if there are more than 999 pages), and `ext` comes from the sniffed type. Pages already in the HTTP cache are copied, not fetched again.
4. Each page is retried up to **3 times** with exponential backoff (1 s, 4 s, 10 s) on `NETWORK`, `TIMEOUT`, HTTP 5xx/429 or decode failure.
5. When every page succeeds: write `ComicInfo.xml` (series, title, number, writer, genre, summary, web URL) if `downloads.writeComicInfo` (default on). Then either rename the temp dir to `<chapterDir>/` and write the `.complete` marker, or, if `downloads.saveAsCbz` (default **off**), zip the pages (stored, no compression) to `<chapterDir>.cbz.tmp` and rename that to `.cbz`. Set `state='done'`, `path` and `bytes`.
6. If any page fails after retries: `state='error'`, `error` = the PLG-25 code of the first failure. The temp dir is kept so a retry can skip the pages it already has.
- **DL-05** A chapter MUST never be marked `done` unless every page in its page list was written and checked. A partial chapter is never readable as "downloaded".

## Storage location
- Default: app-specific external storage (`Android/data/<pkg>/files/rnyomi`). No permission is needed, but it is deleted on uninstall. The settings screen says so.
- Alternative: a user-picked folder via SAF (`ACTION_OPEN_DOCUMENT_TREE`, persisted URI permission). Changing the location does **not** move existing downloads in v1. Instead the user sees "Existing downloads stay in the old location and remain readable", and the old root stays registered for reading.
- **DL-06** Before each chapter, the host checks free space. If less than **100 MB** is free, the queue pauses with the notification "Storage almost full" and the error `STORAGE_FULL`.

## Network policy
- `downloads.wifiOnly` (default off): while on a metered network, the queue stays paused with the notification "Waiting for Wi-Fi". It resumes automatically.
- **DL-07** When connectivity is lost, active chapters move back to `queued` (they are not failed) and the service waits for the network. It resumes automatically within 10 s of connectivity returning.

## Queue screen (More → *Download queue*)
- A list grouped by series: chapter name, a progress bar (`pagesDone/pagesTotal`), state and error text.
- Drag handles to reorder. Overflow per item: *Move to top*, *Move to bottom*, *Cancel*. Per series: *Move series to top*, *Cancel all for series*.
- Top bar: *Pause/Resume* (FAB), overflow *Clear queue*, *Retry failed*, *Sort by upload date* / *by chapter number*.
- **Empty:** "No downloads queued".
- **DL-08** Cancelling a download deletes its temp files and its `download` row. Cancelling a `done` row is not possible from the queue; that is *Delete download* on the details page.

## Deletion
- *Delete download* (details, library bulk action, or after reading) removes the folder or `.cbz` and the `download` row.
- **DL-09** `downloads.deleteAfterRead`: *Off* (default), *Last read chapter*, *Second-to-last read chapter* (keeps one chapter behind as a buffer). Deletion happens as RDR-12 describes. Bookmarked chapters are never deleted automatically (`downloads.keepBookmarked`, default on).
- *Remove series from library* plus the checkbox → deletes every download for that series.

## Auto download
- `downloads.autoDownloadNew` (default off): new chapters found by a library refresh (LIB-10) are queued for library series only.
- `downloads.downloadAhead` (default off, options 2/3/5/10): while reading a series in the library, the next N unread chapters are kept queued or downloaded.

## Data touched
`download`, `chapter`, file system, `setting`.

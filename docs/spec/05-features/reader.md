# Reader

## Purpose
Show a chapter's pages quickly and comfortably, keep progress saved, and move between chapters without friction.

## User stories
- I can read right-to-left, left-to-right, vertically or as a continuous webtoon strip, and remember a choice per series.
- I can turn pages by tapping, swiping or using the volume keys.
- I can zoom into panels.
- I can jump to any page with a slider.
- Pages load before I reach them.
- When I finish a chapter, the next one is ready.
- My place is saved even if the app is killed.

## Reading modes
| Mode id | Behaviour |
|---|---|
| `paged_rtl` | Pages one at a time, next page to the **left** (default) |
| `paged_ltr` | Next page to the right |
| `paged_vertical` | Pages one at a time, next page below (vertical swipe) |
| `webtoon` | Continuous vertical scroll, pages edge to edge, no gaps |
| `webtoon_gaps` | Like webtoon, with a 16 dp gap between pages |

- **RDR-01** The effective mode is `manga.readerMode` if set, otherwise the setting `reader.defaultMode`. Changing the mode in the reader sheet saves it to `manga.readerMode`. The sheet has *Reset to default*.
- **RDR-02** Changing modes MUST keep the current page.

## Layout & chrome
- The reader opens full-screen and immersive (system bars hidden, `reader.fullscreen`, default on). It respects display cutouts (`reader.cutoutMode`: *Fill* / *Avoid*, default *Avoid*).
- Tapping the menu zone toggles the **overlay**:
  - **Top:** series title and chapter name; actions *Bookmark chapter*, *WebView*, *Share page*, *Reader settings*.
  - **Bottom:** *Previous chapter* button · page slider (`1 … N`, with the label "X / N") · *Next chapter* button; a second row with quick toggles for *Mode*, *Rotation lock*, *Crop borders* and *Settings*.
  - In RTL mode the slider is mirrored, so dragging left moves forward.
- A small page indicator "X / N" in the bottom centre stays visible when the overlay is hidden (`reader.showPageNumber`, default on).
- **RDR-03** The overlay MUST hide automatically when a page turn starts, and MUST NOT move the page content when it shows or hides (it is drawn over the page).

## Navigation input
**Tap zones.** The screen is divided into a 3×3 grid, and each cell maps to *Prev*, *Next* or *Menu*. Presets (`reader.tapLayout`):
| Preset | Description |
|---|---|
| `default` | Left column = prev, right column = next, centre column = menu (for RTL, the meaning of left and right swaps so that *left* = next) |
| `l_shaped` | Top row and left column = prev; bottom row and right column = next; centre = menu |
| `kindle` | Left column = prev; the other two columns = next; top-centre = menu |
| `edge` | Left and right columns = next; centre column = prev (one-hand), top-centre = menu |
| `disabled` | Taps only toggle the menu |

- `reader.tapInvert`: *None* / *Horizontal* / *Vertical* / *Both*.
- `reader.showTapZonesOnOpen` (default on): briefly shows coloured overlays of the zones for 1 s the first time the reader opens and after the layout changes.
- **RDR-04** In webtoon modes, *next* and *prev* scroll by 75 % of the viewport height instead of changing page.

**Swipe/drag:** paged modes use a pager with snapping; a fling or a drag past 30 % width changes page. Swiping past the last page goes to the transition page (RDR-14).

**Volume keys:** `reader.volumeKeys` (default off) maps vol-down to next and vol-up to prev (`reader.volumeKeysInvert` swaps them). Volume keys are captured only while the reader is in the foreground and the overlay is hidden.

**Zoom:**
- Pinch to zoom (1×–5×). Double-tap toggles between fit and 2× at the tap point. Panning is clamped to the page bounds.
- **RDR-05** In paged modes, while zoomed in, a horizontal swipe pans the image. A page change happens only when the image is already at its edge and the gesture continues. Zoom belongs to one page. However the page changes (edge drag, tap zone, volume key, page bar, chapter switch), the page left behind zooms out, so swiping between pages works again on the new one. A touch that moves more than 16 px is never a tap or double-tap, so a swipe can't land as a tap where the finger lifts. In webtoon mode, zooming scales the whole strip and vertical scroll keeps working.

## Display settings (reader sheet → *Display* tab; global, no per-series override unless stated)
| Setting | Options | Default |
|---|---|---|
| `reader.scaleType` (paged) | Fit screen, Fit width, Fit height, Original size, Smart fit (fit width for tall pages, otherwise fit screen) | Fit screen |
| `reader.zoomStart` (paged, when the page is wider than the screen) | Automatic, Left, Right, Center | Automatic (right for RTL) |
| `reader.cropBorders` | Removes uniform white or black margins (detected per page, ≥ 98 % uniform rows/columns) | off |
| `reader.webtoonSidePadding` | 0–25 % | 0 % |
| `reader.background` | Black, Gray, White, Automatic (by page edge brightness) | Black |
| `reader.keepScreenOn` | | on |
| `reader.orientation` | Follow system, Portrait, Landscape, Locked to current | Follow system |
| `reader.dualPageSplit` (paged) | Off, Auto (splits landscape spreads into two pages in reading order) | Off |
| `reader.brightness` | Custom brightness slider overlay (-75…+100) | off |
| `reader.colorFilter` | Optional RGBA overlay with blend mode | off |
| `reader.grayscale`, `reader.invert` | | off |

- **RDR-06** Display settings changed in the reader sheet MUST apply live without reloading pages. Only crop borders and dual-page split may re-lay-out the current page.

## Page loading
- **RDR-07** When a chapter opens, the page list is resolved from the **download** if `download.state = done` (DAT-05). Otherwise it comes from `getPages` on the source. A downloaded chapter MUST open with no network access at all.
- **RDR-08** Pages load in priority order: current → next `reader.preloadCount` (default **5**, range 2–10) → previous 1. Preloading downloads the image itself (to a cache file, with the source's headers and with progress), not just its address, so pages ahead are ready before they are shown; at most two preloads download at once and the page being shown never waits for them. The window slides with the reader: each page turn starts the next unseen page. In webtoon mode, the visible pages come first. Pages outside the window ±(preload + 2) may be released from memory. Decoded (XOR/AES) pages go to the same cache files rather than staying in memory. The webtoon strip is a recycling list (FlashList): only pages within about a screen of the viewport are rendered, and only a few spare page views are kept for reuse.
- **RDR-09** Each page shows its own state: *loading* (centred spinner with byte progress when Content-Length is known), *loaded*, or *error* (message plus *Retry*; for `CHALLENGE`, *Open in WebView*). One failed page MUST NOT stop the others from loading.
- Pages that need `resolvePage` (lazy `pageUrl`s) are resolved in preload order, at most 2 at a time.
- Image requests use `getImageRequest`, or `imageUrl` plus the source headers (PLG-18), and go through the shared HTTP disk cache (`cache/images`, LRU, size `reader.cacheSizeMb`, default 256 MB).
- **RDR-10** Supported formats: JPEG, PNG, WebP, GIF, AVIF and HEIF where the Android version supports them, and JPEG XL through the bundled decoder. Animated GIF and WebP pages play and loop (Fresco; animated WebP is turned on by the `withAnimatedWebp` config plugin). When the pipeline downloads a page it checks the bytes for more than one frame: GIF blocks are walked, and WebP's VP8X animation flag is read. Animated pages skip border cropping, automatic background and slicing, which all work on a single frame. An unsupported image shows the page error "Unsupported image format".
- Long-press on a page opens the page sheet: *Save image* (to `Pictures/rnyomi/`), *Share image*, *Set as cover* (library series only; local copy per DAT-10), *Copy image*.

## Progress
- **RDR-11** When the current page changes, `lastPageRead` is written after a debounce of 500 ms. It is also written immediately on `onPause`/background and on leaving the reader. Progress MUST survive process death, so that no more than 1 page is lost.
- **RDR-12** A chapter is marked `read = 1` when its **last page becomes the current page**. In webtoon modes, that happens when the bottom of the last page is within the viewport. When a chapter is marked read, `lastPageRead` is reset to 0. If `downloads.deleteAfterRead` is on, the chapter's download is queued for deletion when the user moves to the next chapter or leaves the reader, never while they are still on it.
- **RDR-13** On opening a chapter, a `history` row is upserted with `lastReadAt = now`. Time spent with the reader in the foreground is added to `readDurationMs` when the user leaves the chapter.
- *Incognito mode* (`reader.incognito`, a quick toggle in More, off by default): while on, no history is written and no progress is saved. The reader shows a small *Incognito* badge in the overlay.

## Chapter transitions
- **RDR-14** At the end of each chapter there is a **transition page** (and a matching one before the first page). It shows "Finished: <current>" and "Next: <next>" (or "Previous: …"). It warns "N chapters missing between them" when the chapter numbers jump by more than 1 (both numbers known),. It shows nothing else: no download state, hint or button. If there is no next chapter, it shows "There's no next chapter".
- **RDR-15** Swiping or tapping past the transition page carries on into the adjacent chapter **in the same reader instance**, without reopening the screen, as in Mihon. There is no button.
  - **Paged:** past the end transition the pager holds the next chapter's first page, and before the start transition it holds the previous chapter's last page. When a swipe settles there, that chapter becomes current on that same page. Its pages are usually loaded already, so nothing reloads; going back lands on the previous chapter's last page.
  - **Webtoon:** the chapters read as one continuous strip: the previous chapter's pages, a transition, the current chapter, a transition, the next chapter's pages. The chapter whose page is at the top of the screen is the current one. Scrolling into a neighbour makes it current where it is: the list doesn't reload, jump or restart at its first page, and scrolling back up continues at the previous chapter's last page. While the list stays mounted the strip only grows: a neighbour's pages join the end as they load, and a chapter scrolled past stays in it, so nothing on screen moves. A neighbour whose pages aren't loaded yet stands in as a loading block, and reaching it opens that chapter (it loads). The strip has a screen's height of empty room at each end.
  - Only the user's own swipes switch chapters, not the list settling after a load. A tap or volume key on a transition, in its direction, also switches. With no adjacent chapter, nothing lies past the transition. The previous chapter's page list and last image load in the background while the current page is within `reader.preloadCount` of the start.
- **RDR-16** When the current page is within `reader.preloadCount` pages of the end, the host resolves the **next chapter's page list** in the background, together with its first `preloadCount` images. A failure there shows only on the transition page, with *Retry*.
- In webtoon modes, the next chapter is appended to the strip, with the transition block in between (seamless scroll).
- **RDR-17** "Adjacent chapter" means the next or previous chapter in **reading order** (DET-05). The setting `reader.skipRead` (default off) skips chapters that are already read, and `reader.skipFiltered` (default on) skips chapters hidden by the series' chapter filter. Chapters that share a number (several scanlators) are deduplicated by preferring the scanlator of the chapter being read.

## Entry & exit
- **RDR-18** The reader is opened with `(mangaId, chapterId)`. It does not need the source to be reachable if the chapter is downloaded.
- **RDR-19** Start page: if the chapter is unread and `lastPageRead > 0`, open there. Otherwise open at page 0. Opening from the slider or the transition page overrides this.
- **RDR-20** "Continue reading" (from the library, history or the details FAB) opens the chapter chosen by DET-05.
- **RDR-21** Stitch pages, set per series in the reader sheet (`manga.stitchPages`, 0 = off, else N ≥ 2): for sources that cut one page into slices, every N pages are shown as one page, joined top to bottom without gaps. With N = 2, pages 1 and 2 are page 1, pages 3 and 4 are page 2, and so on: the page number, total and slider count stitched pages. `manga.stitchOffset` (default 0) leaves that many leading pages on their own before stitching starts, for chapters whose slices do not line up from page 1: with N = 2 and offset 1, page 1 stays alone, pages 2 and 3 are page 2, and so on. In paged modes the joined page is scaled by the scale type like any page; in webtoon modes it is shown at full width. Showing a stitched page marks all of its slices read (progress is still saved by source page, so changing N keeps the place). Dual-page split is off while stitching.
- Back exits to the previous screen, and progress is written (RDR-11).

## Accessibility
- Every overlay control has a content description. The page view announces "Page X of N" on change, when a screen reader is active.
- In TalkBack mode the tap zones are turned off, and explicit *Previous page* / *Next page* buttons appear in the overlay.

## Data touched
`chapter` (read, lastPageRead, pageCount), `history`, `manga.readerMode`, `setting`, `download` (delete-after-read).

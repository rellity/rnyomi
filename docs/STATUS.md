# Implementation status

This document records where the code stands against the spec in [docs/spec](spec/README.md): what each milestone delivered, where the implementation deviates from the spec, and what has **not** been verified. It is updated when each milestone is committed.

## Environment limits (apply to every milestone)
- No Android SDK is available in the build environment, so **no APK has been built and nothing has run on a device or emulator**. "Verified" below means one of these: unit/component tests under Jest, `tsc`, ESLint, a successful Metro bundle (`expo export --platform android`), or a successful `expo prebuild`.
- Requirements whose test level is **F** (performance), **M** (manual/device), **N** (native) or **E** (end-to-end on device) are therefore unverified unless noted. This includes NFR-01/02/05/08 and ARC-03/04.

## M1 — Plugin host
Delivered: QuickJS sandbox, host API, repos, install/update/uninstall, plugin UI. See commit `M1: plugin host…`.

Deviations (also recorded in [02-architecture.md](spec/02-architecture.md#runtime-deviations-in-v1) and [04-plugin-system.md](spec/04-plugin-system.md)):
- Plugins run on the JS thread (asm.js QuickJS), not on native threads (ARC-03, PLG-16).
- The private-network guard checks literal hosts only, with no DNS resolution (PLG-17).
- `followRedirects: false` may not be honoured by React Native's fetch.

## M2 — Browse, details, library
Delivered:
- `SourceGateway` (ARC-02), Sources tab, catalogue (popular/latest/search/filters, infinite scroll), global search.
- Series details (sort/filter sheet, selection, mark previous, resume FAB), chapter sync (DAT-06/07), details merge (PLG-10).
- Library (grid/list, sort/filter/display sheet, search, selection, refresh with progress/cancel/summary).
- WebView challenge screen (PLG-21), open-link resolver (ARC-06), startup GC (DAT-04, migration 0003).

Deviations and gaps:
- **LIB-09:** library refresh shows in-app progress and can be cancelled. There is **no system notification**, and the refresh **does not survive backgrounding** (that needs an Android foreground service). The downloads service planned for M4 is the place to host it.
- **ARC-06:** links open through the `rnyomi://open?url=…` deep link and the in-app *Open link* screen. An Android `ACTION_SEND` share target and `VIEW` intent filters for http(s) links are **not wired**, because they need native intent handling.
- **BRW-04:** long-press toggles the library with Undo, but there is **no haptic feedback** (`expo-haptics` is not added).
- **Lists** use `FlatList`, not FlashList. The scroll budgets (NFR-02/05) are unmeasured.
- **Covers** load by plain URL, without the source's image headers. Sites that require a `Referer` for covers will show the placeholder. Cover copying to `files/covers` (DAT-10) is not implemented yet.
- **DAT-05** (download index reconciliation) depends on downloads and is part of M4.
- **PLG-21 cookie sharing** relies on Android's shared cookie store between the WebView and React Native networking. This is unverified on a device.

## M3 — Reader and history
Delivered:
- Domain reader logic: effective mode (RDR-01), start page (RDR-19), adjacent chapter with skip-read, skip-filtered and scanlator dedupe (RDR-17), transition info (RDR-14), preload order (RDR-08), tap zones, tile geometry, and history day groups (HIS-01).
- `ProgressTracker`: 500 ms debounced `lastPageRead`, an immediate flush on pause and leave, read on the last page with progress reset (RDR-11/12), history upsert and foreground-only duration (RDR-13), incognito, and delete-after-read selection (`last`/`secondLast`; the deletion itself is wired in M4).
- `ReaderController`: page list from the download first, else the source (RDR-07); in-place chapter switching (RDR-15); background next-chapter preload with an error and retry on the transition page (RDR-16); a per-instance page-image cache.
- `PageImagePipeline`: plain and tiled images load from the request with the source's headers; XOR- and AES-encoded images are fetched, decoded, type-sniffed (RDR-10) and shown as data URIs (PLG-24).
- Reader screen:
  - paged LTR/RTL/vertical and webtoon (with and without gaps);
  - tap zones with the on-open overlay, page-number indicator, and overlay (bookmark, settings, page slider, chapter buttons, incognito badge);
  - reader settings sheet (per-series mode plus *Reset to default*, live display settings);
  - keep-screen-on (`expo-keep-awake`) and fullscreen status bar.
- History tab: one row per series, day headers, search, paging by 50, *Resume* (HIS-02), remove entry or series, clear all, and the incognito empty state. The library has a *Continue reading* button (RDR-20, `library.continueButton`).

Deviations and gaps:
- **No native page view.** The reader is built on JS `FlatList` pagers rather than the native `rnyomi-pageview` component described in 02-architecture. Smoothness budgets (NFR-04/06) are unmeasured.
- **RDR-05 zoom is not implemented.** Pinch and double-tap zoom need a gesture/zoom view (`react-native-gesture-handler` and Reanimated). Scale types are approximated with `resizeMode`; *Fit width* and *Smart fit* on tall pages scroll vertically.
- **Swiping past the last page** does not switch chapters. The transition page is reached by swiping, and the next chapter is opened by tapping a *next* zone or the *Read next chapter* button.
- **Not implemented:**
  - volume keys, `reader.orientation`, crop borders, dual-page split, brightness and colour filters, grayscale and invert;
  - automatic background (falls back to black);
  - *Share page*;
  - animated images (React Native shows them as-is).
- **Tiles:** spec 04 §4.6 did not define `order`. It is now defined (output position `i` takes scrambled tile `order[i]`, row-major). Descrambling is done with cropped image views, not by re-encoding, so PLG-24's "downloaded files contain the descrambled image" is left to M4.
- **Image cache** is the platform image cache plus per-instance request memoisation. `reader.cacheSizeMb` is not enforced (ARC-04).
- **Preloading** resolves page requests ahead. Bytes are fetched ahead only when the image view renders them (the window is ±2 items). `Image.prefetch` cannot send headers.

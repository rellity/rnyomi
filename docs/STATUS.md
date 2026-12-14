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

## M4 — Downloads and local source
Delivered:
- **Downloader** (domain, over file-system, queue and page-fetcher ports):
  - DL-01 idempotent queueing; DL-03 per-source concurrency (one chapter per source, `pagesPerChapter` pages in parallel).
  - DL-04 algorithm: temp dir, `NNN.ext` pages from the sniffed type, 1/4/10 s retries, `ComicInfo.xml`, `.complete` marker, or a stored CBZ written via `.cbz.tmp` and a rename.
  - DL-05: chapters are never marked done while pages are missing; a retry skips pages already on disk.
  - DL-06 free-space pause, DL-07 network wait and automatic resume, DL-08 cancel, DL-09 delete-after-read honouring `keepBookmarked`.
- **Paths and reconciliation:** DAT-09 path sanitising and collision suffixes; DAT-05 reconciliation on startup.
- **Reading:** downloaded chapters open from disk with no source call (RDR-07).
- **Download queue screen:**
  - grouped by series, with progress and state/error text;
  - pause/resume; move to top/bottom, cancel, move or cancel a whole series;
  - retry failed, sort by number or date, clear queue.
- **Details:** a per-chapter download/cancel/retry button; download and delete for a selection; a *Download* menu (next 1/5/10, all unread); *Remove and delete downloads*.
- **Auto-download:** new chapters from a library refresh (`autoDownloadNew`) and download-ahead while reading (`downloadAhead`).
- **Local source** (LOC-01..05): series folders with CBZ/ZIP or image-folder chapters; natural sort; hidden entries ignored; unsupported formats reported. Metadata precedence is details.json → ComicInfo → directory name. ZIP pages are read by entry from the central directory with random-access reads, and deflated entries are inflated in memory, with no extraction. Local chapters count as downloaded. The catalogue empty state explains the folder layout.
- **Covers (DAT-10):** a library cover is copied to `files/covers/<sha1>.<ext>` (migration 0004 `manga.coverLocal`), and library and history rows prefer the local copy.

Deviations and gaps:
- **DL-02: no foreground service and no notification.** The downloader runs on the JS thread while the app process is alive. When the app is backgrounded for long, Android may suspend or kill it; queued work resumes at the next start. The queue screen says "Downloads run while rnyomi is open."
- **DL-07 / Wi-Fi only:** the engine supports network and metered-network waits, but no connectivity source is wired (that would need `@react-native-community/netinfo` or `expo-network`). Today a lost connection shows up as page failures: retries, then `error`.
- **Storage location:** only the default app-specific location (`<documents>/rnyomi`). SAF folder picking (downloads and `local.folders`) is not implemented. Extra local folders are accepted only as plain file paths.
- **Tiles (PLG-24):** tiled pages are stored scrambled, with a `tiles.json` sidecar that the reader applies; they are not re-encoded descrambled. XOR/AES pages are stored decoded.
- **DL-04 cache reuse:** pages are always fetched again rather than copied from the image cache.
- **Drag-to-reorder** in the queue is replaced by *Move to top/bottom*.
- **LOC-04:**
  - scanning runs on the JS thread, and every first catalogue page rescans the folders;
  - the 1,000-series / 10 s budget is unmeasured;
  - a cover from the first page of an archive-only series is not generated (`cover.*` or a folder chapter's first image is used).
- **DAT-10:** covers are persisted when added to the library, but not removed when a series leaves the library.
- **NFR-03 and NFR-13:** offline behaviour is covered by tests (downloaded and local chapters read with no source calls). The 300 ms open budget is unmeasured.

## M5 — Hardening
Delivered:
- **Security:**
  - NFR-16: seeded fuzzing of the sandbox bridge (`fuzz.test.ts`). It covers random method bodies and arguments, deep recursion, cyclic and huge values, malformed DTOs and throwing proxies. Every call settles with a value or a typed `SourceError`, and the sandbox keeps answering. CI runs 60 iterations; run longer with `FUZZ_ITERATIONS=…` and `FUZZ_SEED=…` (300 passed locally).
  - NFR-17: catalogues of `http://` sources show an *insecure connection* marker.
  - NFR-18: plugin `secret` prefs are stored through `expo-secure-store` (Android Keystore-backed). The plugin prefs table holds only a marker, and uninstalling deletes the secrets.
  - NFR-19: the WebView has file and content access off, no popups or new windows, no mixed content, and no JS bridge.
- **Quality:**
  - NFR-14: a test checks that every pressable control on the library, details, history and reader screens has an accessible label.
  - NFR-15: a test checks that every literal `t()` key exists in `en.json`, and a pseudo-locale test shows that screens render only translated strings.
- **Fixes:**
  - Switching reader mode keeps the current page (RDR-02).
  - Downloads interrupted mid-chapter return to `queued` at the next start (NFR-10).
- **Gates added to `npm run ci`:**
  - `test:coverage` (NFR-23): Jest coverage floors. domain/ is held at ≥ 85 % statements and ≥ 90 % lines; data/ at ≥ 80 % statements and ≥ 83 % lines.
  - `check:trace`: now **fails** if any requirement whose acceptance level includes U or I has no tagged test. It lists the device, E2E, manual and performance IDs it cannot check.
  - `check:apk` (NFR-09): a 40 MB limit. It is skipped when no APK exists and is strict when given a path.

## Final report (end of M5)

**Verified in this environment:**
- `npm run ci` is green: lint, `tsc --strict`, 35 Jest suites (367 tests) and the coverage gate, the clean-room denylist, traceability and the APK check (skipped).
- `expo export --platform android` bundles (1212 modules, about 6 MB Hermes bytecode).
- `expo prebuild --platform android` succeeds.
- Traceability: 130 requirements are defined. **111 have tagged automated tests**, and every U/I-level requirement is tagged.
- Coverage: domain/ about 89 % statements and 95 % lines; data/ about 82 % and 85 %; overall about 80 % and 84 %.

**Not verified: needs a device, an emulator or a release build.** These are the 19 requirements `check:trace` lists as not automated here:
- **Performance (F):** NFR-01..08 and ARC-03. No budget has been measured.
- **Device, native or E2E:**
  - PLG-18 (WebView cookie sharing), ARC-04 (large-page rendering), LIB-09 and DL-02 (background work and notifications), RDR-05 (zoom; not implemented);
  - NFR-11 (crash-free rate), NFR-13 (airplane-mode walkthrough), NFR-20/22 (network captures), NFR-21 (secure screen).
- **NFR-09:** the gate exists, but no release APK has been built or measured.
- **NFR-18:** that `expo-secure-store` actually encrypts at rest is a platform property and is untested here; the tests use an in-memory store.

**Main deviations from the spec**, detailed in the sections above:
- **Engine and rendering:** plugins run on the JS thread (asm.js QuickJS); the reader uses JS FlatList pagers instead of a native page view, and has no zoom.
- **Background work:** there is no foreground service, so library refresh and downloads run only while the app is alive and post no notifications.
- **Storage:** no SAF folder picking; storage is app-specific only.
- **Not wired:** no connectivity source for DL-07, and no share or VIEW intent filters (ARC-06).
- **Not implemented:**
  - NFR-21: `app.secureScreen` (FLAG_SECURE) is not implemented, so incognito blocks history and progress writes but not screenshots;
  - NFR-14: contrast, touch-target and font-scaling audits (only labels are tested);
  - NFR-15: RTL mirroring (it was not exercised).

**Suggested next steps:**
1. Build a dev client on a machine with the Android SDK, then run the E2E and manual list above.
2. Add a native foreground service for downloads and library refresh (DL-02, LIB-09).
3. Add a zoomable page view (RDR-05, ARC-04).
4. Add FLAG_SECURE for incognito (NFR-21).
5. Add NetInfo for DL-07.

## Post-M5 — native work and remaining gaps

This round closed the gaps listed in the M5 final report. None of it has run on a device yet: see "Not verified" below.

**Native module (`modules/rnyomi-native`, Kotlin, autolinked local Expo module).** It is loaded optionally from JS (`requireOptionalNativeModule`), so Jest, web and Expo Go run without it. It provides:
- `WorkService`: a `dataSync` foreground service (a HeadlessJS task service) with a progress notification and Pause/Resume/Cancel actions. It declares FOREGROUND_SERVICE, FOREGROUND_SERVICE_DATA_SYNC, POST_NOTIFICATIONS and WAKE_LOCK.
- Volume-key capture through a `ReactActivityHandler`.
- Image tools: border analysis (crop and automatic background), tall-page slicing with `BitmapRegionDecoder`, and tile descrambling.
- Share and VIEW intent links, both at cold start and through `onNewIntent`.

**Implemented:**
- **DL-02 / LIB-09:** `BackgroundWork` runs the foreground service while downloads or a library refresh have work. Notification actions pause, resume or cancel. A headless task keeps the JS runtime alive until both are idle, and POST_NOTIFICATIONS is requested once on API 33+.
- **DL-07:** `NetworkMonitor` (expo-network). Losing the network, or Wi-Fi when `wifiOnly` is on, sends active chapters back to the queue, and regaining it resumes them. Metered means anything other than Wi-Fi or Ethernet.
- **RDR-05:**
  - Pinch, double-tap and pan zoom (gesture-handler and Reanimated). Overscrolling at an edge turns the page.
  - Zoom start position, dual-page split and border cropping.
  - Automatic background, and colour, brightness, grayscale and invert filters.
  - Volume keys, orientation lock and page sharing.
- **ARC-04:** pages larger than 4096 px on a side are sliced natively and drawn as a stack of slices.
- **PLG-24:** scrambled pages are descrambled natively at download time, so no `tiles.json` sidecar is written. Without the module, the sidecar fallback remains.
- **NFR-21:** `app.secureScreen` (always or incognito) is applied with expo-screen-capture (FLAG_SECURE).
- **ARC-06:** SEND `text/plain` and VIEW http/https intent filters; shared links open the Open link screen.
- **Storage (SAF):**
  - Settings › Downloads › Location picks a folder through the system picker, and Settings › Local source › Folders adds scan folders.
  - `RoutingFileSystem` sends `saf:` paths to a SAF-backed file system.
  - Existing downloads keep their absolute paths, so they stay readable after the location changes.
- **DAT-10:** local covers that no library series references are pruned at startup, which keeps catalogue Undo working.
- **DL-04:** an in-memory LRU of page bytes, so preloading and reading do not fetch the same image twice.
- **BRW-04:** a haptic tick on long-press.
- **DL-08:** drag-to-reorder in the download queue.
- **NFR-14:**
  - A contrast test over all theme tokens. It found and fixed the light theme's `tabInactive`, which was 4.40:1 on raised surfaces.
  - A 48 dp touch-target audit of rendered controls that declare a size.
  - A source scan that rejects `allowFontScaling={false}` and `maxFontSizeMultiplier`.
  - Reanimated animations follow the system reduced-motion setting.
- **NFR-15:** layout outside the reader uses start/end (checked by a source scan), and the generated manifest has `supportsRtl="true"`.
- **Fixes in `expoFileSystem`:** `write` and `move` were not awaited, and `readRange` closed its handle before the read finished.

**Verified here:**
- `npm run ci` is green: 46 suites, 436 tests, coverage floors, denylist, and traceability (116 of 130 requirements tagged; every U/I requirement is tagged).
- `expo export --platform android` bundles 1743 modules, about 7.5 MB of Hermes bytecode.
- `expo prebuild --platform android` succeeds, and the generated manifest contains the SEND and VIEW filters.
- `expo-modules-autolinking resolve` finds `rnyomi-native`.

**Not verified:**
- **The Kotlin has never been compiled** (there is no Android SDK here). Expect possible compile fixes on the first Gradle build.
- Everything device-level:
  - the foreground service and its notification actions;
  - volume keys, FLAG_SECURE and orientation locks;
  - the SAF picker and permission persistence across restarts;
  - share and VIEW intents;
  - gesture feel, slicing and descrambling on real images;
  - TalkBack, 200 % font and Arabic layouts;
  - all F/M/E requirements listed by `check:trace`.

**Deviations that remain:**
- Plugins still run on the JS thread (asm.js QuickJS), not in a native JSI runtime.
- The reader uses JS pagers with gesture-handler zoom instead of a native page view.
- Webtoon zoom scales the whole list horizontally only; vertical movement stays with the list's scrolling.
- Brightness below the system level is drawn as a dark overlay; the window brightness is not changed.
- Background work on Android 14+ runs as a **user-initiated data transfer job**, which has no daily budget. The `dataSync` foreground service (about 6 hours a day on Android 15+) is now only the fallback: below Android 14, or when work starts while the app is in the background (for example, auto-download after a background refresh). If that budget runs out, or the user stops the app from the system task manager, downloads pause with a notice. Opening the app resumes them and takes a job again. See *Android 15 daily limit* below.
- SAF moves work only within one parent folder (as a rename) or as copies of single files. Changing the download location does not move existing downloads, which matches the spec.

### Android 15 daily limit (follow-up to Post-M5)
- `WorkJobService` (Android 14+) is a user-initiated data transfer job, scheduled with `setUserInitiated(true)` and any network. It hosts the same `RnyomiWork` headless JS task through `HeadlessRunner`, which mirrors React Native's `HeadlessJsTaskService`. If it loses connectivity, the system stops it and reschedules it, and JS keeps the queue as it was. If the user stops it from the task manager, JS pauses downloads and cancels the refresh.
- `Work` picks the job when it can be scheduled (app visible, Android 14+) and the `dataSync` service otherwise. The service now catches a refused or over-budget `startForeground` instead of crashing.
- `BackgroundWork` changes:
  - When the platform ends the slot, it pauses only the downloads it was running (a queue the user paused stays paused) and posts a dismissible "Downloads paused" notice.
  - It stops retrying the start in the background, which before this change happened on every queue change.
  - When the app comes back on screen, it resumes those downloads and takes the slot again.
- Notification buttons now go through a broadcast receiver instead of starting the service.
- **Unverified:** it compiles and is in the release APK, but has not yet run on a device. Test on Android 14+: start downloads, then lock the phone for a long session. Test on Android 15+ with the service fallback: download, send the app to the background, and check the notice and auto-resume.

## First release APK (December 2026)
- Built in the cloud environment with the Android SDK (platform 37, build-tools 37.0.0, NDK 27.1, CMake 3.30.5) and JDK 17: `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`. That is arm64 only, and the APK is about 38 MB.
- **First compile of `rnyomi-native`: clean.** The manifest merge includes `WorkService`, `WorkJobService`, `WorkActionReceiver`, the dataSync and user-initiated-jobs permissions, and the SEND/VIEW filters.
- The APK is signed with the debug keystore (the Expo template default), so it can be sideloaded but not published. A Play release needs a real upload key.
- Build environment notes:
  - React Native's `react-android` AAR is served from `repo.reactnative.dev`, which Maven Central redirects to, so that host must be reachable.
  - Gradle's toolchain needs JDK 17 installed locally, because auto-download is blocked.
  - Maven Central can rate-limit (HTTP 429) on a cold cache. Retrying is enough.
- Fixed during this round: concurrent `tiles.json` writes when pages download in parallel. Overlapping writes could corrupt the sidecar; they are now chained per chapter.
- **Read time (HIS-05):** reading time now shows per chapter (series details), per series (History rows and series details) and overall (History tab). Series and overall totals survive clearing history (migration 5).

## Mihon extension support (December 2026)
- The owner chose to run Mihon/Tachiyomi extensions so the keiyoushi repo works. Clean-room status is **retired**: see [01-provenance](spec/01-provenance.md) and `NOTICE`. The denylist check became a provenance check (NFR-24). It requires a `// Vendored from …` header on every file copied from Mihon.
- **Native host** `modules/rnyomi-mihon`:
  - Vendored Mihon code: the source API, the network helpers (no WebView Cloudflare solver) and the delegate-last class loader.
  - Host services: OkHttp 5.4, Jsoup 1.22, kotlinx-serialization 1.11, coroutines 1.11, Injekt 1.16.1, RxJava 1, QuickJS (jitpack) and androidx.preference. R8 keep rules ship as consumer rules.
  - `ExtensionStore` installs a downloaded APK only if it declares lib 1.6 and is signed with the repo's key. The APK is stored read-only in `files/exts`, and its sources are loaded into the process.
  - `SourceBridge` exposes popular, latest, search with filters, details, chapters, pages, images and web URL to JS. Images are fetched with the source's own client into `cache/mihon-images`.
- **JS side:**
  - `mihonIndex.ts` decodes repo.json → index_v2 (gzipped protobuf or JSON) and legacy index.min.json.
  - `PluginManager` treats each extension as a plugin `mihon:<pkg>`, with sources `mihon:<pkg>/<id>`.
  - `SourceGatewayImpl` hands out a `MihonSource`, so browse, details, reader, downloads and refresh work unchanged.
  - The plugin list gained a search box, because keiyoushi alone lists 1,728 extensions.
- Spec: [04b-mihon-extensions](spec/04b-mihon-extensions.md) (MHN-01..09).
- **First device test (fixed):** installing MangaDex failed with Injekt's "TypeReference constructed without actual type information". R8 had stripped the generic signatures that `fullType<T>()` reads. Host services are now registered with explicit class keys, and the consumer rules keep `Signature` attributes and every `FullTypeReference` subclass (extensions' own `injectLazy()` needs this too).
- **Extensions installed on the device (MHN-09):** rnyomi now finds extensions installed as apps (e.g. through Mihon), using `QUERY_ALL_PACKAGES` as Mihon does. All of them load automatically, whatever key signed them (the owner's choice: no Trust step). Uninstalling one opens Android's uninstall dialog.
- **Second device test (fixed):** browsing a keiyoushi source failed with "CloudflareInterceptor must be present in default client". keiyoushi's `KeiSource` checks the default client's interceptors by class name. Mihon's WebView Cloudflare solver is now vendored and installed in the default client, so those sources start and simple Cloudflare challenges are solved.
- **Third device test:** opening a source closed the app. The cause isn't known yet; nothing can be reproduced here (no emulator). The five current keiyoushi APKs tested (MangaDex, Asura Scans, Infinite Scan, TCB Scans, Kiryuu) link fully against the release dex: no missing classes or members. Two changes so the next failure can be read and doesn't close the app:
  - **Settings → Logs (SET-04):** the last crash's stack trace (Kotlin or JS), rnyomi's own log and Android's log for rnyomi, with copy, share and clear. Mihon bridge failures are logged with the extension's stack trace.
  - **Per-screen error boundary:** a JS error while drawing a screen now shows "Something went wrong" with Go back / Try again, instead of closing the app.
- **Fourth device test (fixed):** MangaDex browsed, but covers and pages didn't load. Two causes, both reproduced against the live MangaDex API by running the extension under Robolectric (`ExtensionSmokeTest`, opt-in):
  - Page images were made with `Page(url, imageUrl)`, which has no index. Extensions built for lib 1.6 read `Page.index`, which then throws "Only available for a Page made with an index". Every page image now carries its index.
  - Covers went through `imageRequest`, and MangaDex parses `page.url` there. Covers are now fetched the way Mihon does it: a GET of the thumbnail URL with the source's headers on the source's client. Browse, search, details, library and history now load covers through their source (`useCover`), because MangaDex's cover host sends a bare request to a challenge page.
  - Not checked here: MangaDex's chapter and page lists. They run on a device, but the dex-to-jar conversion used for the local test can't run them.
- **Fifth device test (fixed):** chapters only appeared after Retry. Sources refuse a second `getMangaUpdate` for a manga while one runs, and the details screen asks for details and chapters at once; the bridge now queues them per manga. The Popular/Latest/Filters chips stretched to fill the screen while a catalogue loaded; the chip row no longer grows.
- **UI pass:** header actions are icon buttons (labels kept for screen readers); series details have a cover backdrop, status and source lines with icons, and Library/WebView action tiles; the catalogue grid is three across on phones; sources show an initial avatar and language names; error and empty states have icons, with error details in a selectable box; More and Settings rows have icons.
- **Sixth device test (fixed):** any React Native request that set cookies crashed the app with `NoClassDefFoundError: okhttp3/internal/Util`. RN's cookie jar (okhttp-urlconnection 4.9) calls an OkHttp 4 internal that OkHttp 5 (needed by extensions) removed; the app now uses the OkHttp 5 cookie jar. The reader shows each page's download percentage while it loads.
- **rnyomi plugin repo (PLG-27):** rnyomi's own JS plugins live in github.com/rellity/ext, which commits its built index and bundles; the app reads them raw at `https://raw.githubusercontent.com/rellity/ext/main/index.json`. The app adds that repo once on first run (removing it sticks), moves the earlier in-app built-in repo to it, and refreshes stale repos when Browse → Plugins opens, so plugin fixes ship by pushing to ext with no app rebuild. First plugin: nhentai 1.1 (NSFW) on the site's API v2, with the CDN config, 429 waits, a gallery cache and an optional API key; tested against fixtures in the v2 shapes, as the live site isn't reachable from here.
- **Logo:** lowercase "rn" on a violet circle (`assets/logo.svg`, generated by `tools/logo/generate-icons.js`); used for the launcher, adaptive and themed icons, and the splash.
- **Not yet supported (MHN-07):** extension settings screens.
- **Unverified:** browsing and reading through an extension on a device.

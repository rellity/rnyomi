# 02 — Architecture

## 1. Stack

| Concern | Choice | Why |
|---|---|---|
| Framework | React Native (New Architecture: Fabric + TurboModules/JSI), **Expo SDK with prebuild / dev client** | Expo modules and tooling, with full native access when needed |
| Language | TypeScript, `strict: true`, no `any` in `domain/` or `data/` | |
| Navigation | React Navigation: native stack + bottom tabs | Native transitions, deep links |
| Server/remote state | TanStack Query | Caching, pagination and cancellation for source calls |
| Local UI state | Zustand (small per-feature stores) | |
| Database | `expo-sqlite` (synchronous JSI API available) + Drizzle ORM + SQL migrations | Typed queries, reactive invalidation |
| Lists | FlashList | Large libraries and chapter lists |
| Images | `expo-image` (cover grids) + a custom native **page image view** for the reader (see §5) | Headers, disk cache, large-bitmap tiling |
| Gestures/animation | `react-native-gesture-handler`, Reanimated | Reader zoom/pan, swipe actions |
| Plugin runtime | **v1: QuickJS compiled to pure JavaScript** (`quickjs-emscripten-core` + the `asmjs` release variant), one runtime per plugin, host API implemented in TypeScript. **Planned: a JSI module `rnyomi-quickjs`** embedding QuickJS-ng on native threads, behind the same `QuickJsSandbox` interface | Isolation and resource limits (see 04 §3) with no native code in v1. See *Runtime deviations* below |
| Background work | **Custom native Android foreground service** (`rnyomi-downloader`, Kotlin) for downloads; WorkManager reserved for v1.x scheduled updates | A long-running, reliable queue that survives the JS runtime being paused |
| Storage | `expo-file-system` (app-private) + a native SAF helper module for user-picked trees | |
| Archives | Native ZIP reader/writer (java.util.zip via the native module) | Fast CBZ reads, no full extraction |
| WebView | `react-native-webview`, sharing a cookie jar with OkHttp through `CookieManager` sync | Anti-bot challenge flow (PLG-21) |
| i18n | `i18next` + ICU message format | |
| Testing | Jest + React Native Testing Library; Maestro for E2E on an emulator; JVM unit tests for native modules | |

## 2. Layers and module boundaries

```
app/                 navigation container, providers, theme
ui/                  design system: tokens, primitives (Button, Sheet, Badge, CoverCard…)
features/
  library/ browse/ details/ reader/ downloads/ history/ settings/
     screens/  components/  hooks/        (may import ui/, domain/)
domain/              use cases + entities (pure TS, no RN imports)
  library/  chapters/  reading/  downloads/  sources/
data/
  db/                schema, migrations, repositories (Drizzle)
  plugins/           PluginHost (TS facade over rnyomi-quickjs), repo client, installer
  downloads/         TS bridge to rnyomi-downloader
  files/             path builder (DAT-09), SAF, archive access
  settings/          typed settings store
native/
  rnyomi-quickjs/     C/C++ + Kotlin, JSI (planned; v1 uses the asm.js build, see Runtime deviations)
  rnyomi-downloader/  Kotlin foreground service
  rnyomi-pageview/    Kotlin Fabric view for reader pages
```

- **ARC-01** Import direction is `features → domain → data`. `domain/` MUST NOT import React, React Native or Expo, and `features/` MUST NOT call `data/` directly. ESLint `import/no-restricted-paths` rules enforce this.
- **ARC-02** Every call into a source goes through `domain/sources/SourceGateway`, which resolves `sourceId` to either a plugin source (`PluginHost`) or the native local source. Features never see the plugin runtime.

### Key use cases (`domain/`)
| Use case | Responsibility |
|---|---|
| `fetchCatalogue(sourceId, kind, query, filters, page)` | Popular, latest or search; returns `MangaRef[]`; upserts minimal `manga` rows (DAT-03) |
| `openSeries(sourceId, url)` | Upsert the series and return its id; trigger a details+chapters refresh if stale |
| `refreshSeries(mangaId)` | `getMangaDetails` + `getChapters` → merge (PLG-10) → sync (DAT-06) |
| `refreshLibrary()` | Refresh every series in the library with bounded concurrency; report progress |
| `setInLibrary(mangaId, bool)` | Toggle; copy the cover (DAT-10) |
| `loadChapterPages(chapterId)` | Downloaded pages if present, else `getPages` |
| `saveProgress(chapterId, page, durationDelta)` | Update `lastPageRead`/`read`; upsert history |
| `markChapters(ids, {read?, bookmark?})` | Bulk update |
| `enqueueDownloads(chapterIds)` / `deleteDownloads(chapterIds)` | |
| `installPlugin`, `updatePlugin`, `uninstallPlugin`, `addRepo`, `removeRepo` | See 04 |

## 3. Threading and concurrency
- **ARC-03** The UI JS thread MUST NOT do blocking work longer than 8 ms. Plugin execution, HTML parsing, image decoding, ZIP access and downloads run on native background threads. DB queries use the async API from UI code. The synchronous API is allowed only in reader progress writes of 2 ms or less.
- Each QuickJS context has its own native thread (PLG-16). Host I/O (OkHttp) runs on a shared bounded dispatcher.

### Runtime deviations in v1
The v1 plugin runtime is QuickJS compiled to asm.js, so it runs inside the React Native JS thread (Hermes). It needs no WebAssembly and no native module. This choice ships a working, sandboxed runtime without a native build, but it differs from the target design in these ways:
- **ARC-03 / PLG-16 (threading).** Plugin code runs on the JS thread, not a background thread. Calls are serialised per plugin and bounded by the CPU budget (PLG-15), so a busy plugin can still cause dropped frames for up to that budget. The native JSI module that moves execution off-thread is a tracked performance item. It must keep the `QuickJsSandbox` interface so that nothing above `data/plugins/runtime` changes.
- **Memory and stack limits** are enforced by QuickJS inside the asm.js heap. The QuickJS stack limit is set to 192 KB, so the engine's own overflow check fires before the host (Hermes) stack overflows.
- **Bundle size.** The engine adds about 3 MB of Hermes bytecode to the app bundle.
- **Metro.** The engine package imports a Node built-in on a Node-only code path. `metro.config.js` resolves that import to an empty module (`tools/metro/empty-module.js`), and Hermes never takes that path.
- **Native module layout.** v1 ships one local Expo module, `modules/rnyomi-native` (Kotlin), in place of the separate `rnyomi-downloader` and `rnyomi-pageview` modules. It holds the `dataSync` foreground service (a HeadlessJS task that keeps the JS downloader and library refresh alive, so the download logic stays in TypeScript), volume-key capture, share and VIEW intent links, and image helpers: border analysis, region-decoded slicing and descrambling.
- **ARC-04 (page view).** Pages are drawn with `expo-image` inside gesture-handler/Reanimated zoom views, not a native Fabric view. Pages over 4096 px on a side are cut into region-decoded slices by `rnyomi-native` and drawn as a stack, so they keep full resolution.
- `refreshLibrary` concurrency: at most **3 sources in parallel**, and series within one source run one after another, on top of the per-source rate limits (PLG-19).

## 4. Reactivity
- Repositories expose `observe*` queries (a Drizzle query plus table-change notifications from the SQLite update hook). Screens re-render when underlying rows change. For example, marking a chapter read in the reader updates the library unread badge with no manual refetch.
- TanStack Query caches catalogue pages per `(sourceId, kind, query, filtersHash)` with a stale time of **5 minutes**. They are not persisted.

## 5. Reader rendering
- **ARC-04** Pages are drawn by `rnyomi-pageview`, a native view backed by a subsampling bitmap decoder (region decoding). Images taller than 4096 px or more than 3 screen-heights tall MUST be decoded in tiles, not downscaled into unreadability. Webtoon mode uses a recycling list of `rnyomi-pageview` cells.
- The native view loads from: an HTTP URL plus headers (sharing OkHttp and the disk cache with plugins), a file path, or an entry inside a CBZ. Image transforms (PLG-24) are applied in the native pipeline.

## 6. Error model
- `domain/` returns typed results: `Result<T, AppError>`, where `AppError = { kind: PluginErrorCode | "DB" | "STORAGE_FULL" | "PERMISSION" | "CANCELLED"; sourceId?; detail? }`.
- **ARC-05** Every screen that loads data MUST render four distinct states: *loading* (skeleton), *content*, *empty* (with illustration and a next action), and *error* (localised message from the PLG-25 table, plus Retry, plus contextual actions such as *Open in WebView*). Offline is shown as an error of kind `NETWORK`, with the extra hint "You're offline. Downloaded chapters are still available."
- Unhandled JS errors are caught by a root error boundary that offers "Restart app" and "Copy error details". Nothing is sent off-device (NFR privacy).

## 7. Deep links and intents
- `rnyomi://series?source=<id>&url=<enc>` and `rnyomi://add-repo?url=<enc>`. Adding a repo through a link still asks for confirmation (PLG-02).
- **ARC-06** An Android `ACTION_SEND`/`VIEW` intent with an http(s) URL is offered to every installed source that implements `resolveUrl` (PLG contract). The first non-null match opens the series or chapter. If none matches, the user sees "No installed source recognises this link".

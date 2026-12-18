# 06 — Non-Functional Requirements

**Reference device** for every budget: a mid-range 2022 Android phone (8 cores, 6 GB RAM, Android 13). In CI this is approximated by a Pixel 6a profile on Firebase Test Lab, or a physical device in the perf lab. Budgets are measured on **release builds**.

## Performance
| ID | Budget |
|---|---|
| **NFR-01** | Cold start to an interactive Library with 500 series: **≤ 1.5 s** (p90) |
| **NFR-02** | Library scroll with 2,000 series: **≥ 58 fps** average, no frame over 32 ms in a 10 s fling test |
| **NFR-03** | Opening a **downloaded** chapter to its first page fully rendered: **≤ 300 ms** (p90) |
| **NFR-04** | Page turn to the next page (already preloaded) fully rendered: **≤ 100 ms** (p95) |
| **NFR-05** | Series details with 2,000 chapters: first render **≤ 400 ms**, smooth scroll as in NFR-02 |
| **NFR-06** | Memory: reader resident set **≤ 350 MB** while reading a 200-page webtoon chapter at 1080 px width; no growth over 20 chapter transitions (leak check ±10 %) |
| **NFR-07** | A plugin call's sandbox overhead (empty method round-trip) is **≤ 2 ms**. Context creation, including loading a 500 KB bundle, is **≤ 150 ms** |
| **NFR-08** | DB: every query on the UI path is **≤ 16 ms** with 2,000 library series and 500,000 chapters (seeded fixture) |
| **NFR-09** | APK size (arm64, release): **≤ 40 MB** |

## Reliability
- **NFR-10** No data loss on process death. Reading progress (RDR-11), library membership and download state are committed before they are acknowledged in the UI.
- **NFR-11** Crash-free sessions ≥ 99.5 % in beta, measured **only** from opt-in local crash logs that the user exports by hand (there is no telemetry; see Privacy).
- **NFR-12** A plugin that misbehaves (infinite loop, OOM, throwing) MUST NOT crash or freeze the app (PLG-15). The app stays responsive and the error is reported per PLG-25.

## Offline
- **NFR-13** With no network: Library, History, Settings, the Download queue, series details (stored data) and reading downloaded or local chapters all work fully. Network-only actions show the offline error state (ARC-05) and never hang. Every network call has a timeout.

## Accessibility
- **NFR-14** WCAG 2.1 AA contrast for text and essential icons in all themes. Touch targets ≥ 48 dp. Every interactive element has a TalkBack label. Font scaling up to 200 % keeps layouts usable. Reduced-motion settings turn off non-essential animation.
- The reader's TalkBack adaptations are in [reader.md](05-features/reader.md).

## Internationalisation
- **NFR-15** All UI strings are externalised (i18next/ICU) with plural rules. English is the source locale. RTL layouts (Arabic, Hebrew) are mirrored, except the reader's page direction, which follows the reading mode. Dates and numbers are formatted for the locale.

## Security
- **NFR-16** The plugin sandbox is the trust boundary (04 §3). The QuickJS build is pinned, and is fuzzed in CI with the host API surface (malformed DTOs, huge strings, deep recursion).
- **NFR-17** Network: TLS only for repos (PLG-01). Cleartext is allowed for plugin HTTP only because some sources need it, and the source page then shows "⚠ insecure connection". There is no certificate pinning. The system trust store is used, with no user CAs in release builds.
- **NFR-18** App-private data is not world-readable. Exported database files are written only where the user chooses. Plugin `secret` prefs (PLG-13) are encrypted at rest with Android Keystore.
- **NFR-19** WebView: JavaScript is on only in the challenge/login browser. The host never adds a JS bridge to it. File access is off.

## Privacy
- **NFR-20** No analytics, telemetry, ads or third-party SDKs that contact the network. The only network destinations are user-added repos, installed plugins' requests, an optional GitHub releases check for app updates (off by default, `app.checkUpdates`), and the AI translation provider the user chose, only while a series has translation on (TRN).
- **NFR-21** Incognito mode (RDR-13) prevents history and progress writes. With `app.secureScreen = incognito` it also blocks screenshots while incognito.

## Content
- **NFR-22** NSFW plugins are hidden by default (PLG-08). Covers from NSFW sources are never shown in the plugin list.

## Maintainability
- **NFR-23** TypeScript strict; ESLint plus layer rules (ARC-01); unit test coverage ≥ 80 % for `domain/` and `data/`; every requirement ID in [08-acceptance.md](08-acceptance.md) has at least one automated test or a documented manual test.
- **NFR-24** Every file copied from another project carries a `// Vendored from <upstream> (<licence>)` header and its upstream is listed in `NOTICE`. A CI script ([01](01-provenance.md)) checks this and fails the build otherwise.

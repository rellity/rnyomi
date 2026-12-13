# 07 — Milestones

Each milestone is shippable as an internal build. "Exit criteria" are the acceptance IDs that must pass ([08](08-acceptance.md)), plus the notes below.

## M0 — Foundations
- Expo prebuild project, New Architecture, TypeScript strict, ESLint with layer rules, CI (lint, typecheck, Jest, clean-room denylist).
- Navigation shell: 4 tabs, stacks, deep-link config, theme tokens, light/dark/AMOLED.
- SQLite + Drizzle schema v1 + migration runner + recovery screen.
- Settings registry and screens (stored values only, no feature wiring yet).
- **Exit:** DAT-01, DAT-08, SET-01..03, ARC-01, NFR-24.

## M1 — Plugin host
- `rnyomi-quickjs` JSI module: context lifecycle, limits, job queue, cancellation.
- Host API: http (OkHttp, cookie jar, rate limiter), html parser, url/encoding, crypto, prefs, log, sleep, env.
- Repo client, installer, update and uninstall flows; Plugins tab and Repos screen.
- `@rnyomi/plugin-types` and `rnyomi-plugin-test` (separate repos), plus the [sample plugin](appendix/sample-plugin.md) and its mock server fixture.
- **Exit:** PLG-01..26 (WebView challenge UI may be stubbed, with PLG-21 detection tested), NFR-07, NFR-12, NFR-16.

## M2 — Browse, details, library
- SourceGateway; Sources tab; catalogue (popular/latest/search/filters); global search.
- Series details, chapter list, chapter sheet, chapter sync (DAT-06/07).
- Library grid/list, sheet, search, selection, manual refresh with notification.
- WebView challenge flow (PLG-21) end to end.
- **Exit:** BRW-*, DET-*, LIB-*, DAT-02..07, ARC-02, ARC-05, ARC-06, NFR-01, NFR-02, NFR-05, NFR-08.

## M3 — Reader & history
- `rnyomi-pageview` native view (tiling decoder, transforms); paged and webtoon modes; tap zones; zoom; overlay; settings sheet.
- Progress, history, transitions and next-chapter preloading.
- History tab.
- **Exit:** RDR-*, HIS-*, ARC-03, ARC-04, NFR-04, NFR-06, NFR-10.

## M4 — Downloads & local source
- `rnyomi-downloader` foreground service; queue screen; storage location, SAF; CBZ/ComicInfo; delete-after-read; auto-download.
- Download reconciliation (DAT-05), path rules (DAT-09), cover persistence (DAT-10).
- Local source scanner and native ZIP page access.
- **Exit:** DL-*, LOC-*, DAT-05, DAT-09, DAT-10, NFR-03, NFR-13.

## M5 — Hardening & release candidate
- Accessibility pass, i18n pass (≥ 1 RTL locale as a test locale), perf lab run of every NFR budget, security review of the sandbox, fuzzing in CI.
- Error-state audit: every screen shows the ARC-05 states.
- **Exit:** every ID in [08](08-acceptance.md) is green; NFR-09, NFR-11, NFR-14, NFR-15, NFR-17..23.

## Suggested team & duration (indicative)
3 engineers (one native-leaning), 1 designer part-time, QA from M2. Duration: about **6 months** to RC (M0 3 wk · M1 6 wk · M2 5 wk · M3 5 wk · M4 4 wk · M5 3 wk).

## Main risks
| Risk | Mitigation |
|---|---|
| QuickJS performance for heavy HTML parsing | Parser and selector engine are native-backed or precompiled into the snapshot (PLG-22); benchmark in M1 against a 1 MB HTML fixture with a target ≤ 150 ms |
| Large/tall images in RN | Native tiled page view (ARC-04) instead of RN `<Image>` |
| Anti-bot challenges change often | Generic detection plus a user-driven WebView flow; no automated solving |
| SAF performance on large libraries | Default to app-specific storage; batch SAF queries; cache the directory listing |
| Plugin ecosystem bootstrap | Publish the types package, test harness, sample plugin and a plugin-authoring guide alongside M1 |

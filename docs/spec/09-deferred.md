# 09 — Deferred Features

These are out of scope for v1. The notes record only how the v1 design leaves room for each one, so it can be added later without breaking schema changes.

| Feature | Phase | v1 hooks / notes |
|---|---|---|
| **Categories** (user-defined library groups, library tabs per category, per-category sort and display) | v1.x | Add `category` and `manga_category` tables. Library settings are already keyed, so `library.sort` can become per category. "Default" category = series with no category |
| **Updates feed** (a tab listing newly found chapters by date) | v1.x | `chapter.dateFetched` already exists. The feed is a query over library chapters ordered by `dateFetched` desc |
| **Scheduled library updates** (periodic background refresh with constraints: Wi-Fi, charging) | v1.x | `refreshLibrary()` already runs in a native service (LIB-09). Add a WorkManager periodic job that calls it |
| **Backup & restore** (library, chapters' read state, history, settings, repos/plugin list to a file; automatic backups) | v1.x | Define a versioned JSON (gzip) format from the DAT tables. Restore matches series by `(sourceId, url)` (DAT-03) |
| **Tracker sync** (external reading-list services, two-way progress) | v2 | Needs OAuth flows and a `track` table. Hooks into `saveProgress` (RDR-11/12) |
| **Source migration** (move a series to another source, keeping read state by chapter number) | v2 | Uses the DAT-07 number matching logic |
| **More archive formats** (CBR/RAR, CB7, PDF, EPUB comics) | v2 | Local source and reader page providers are abstracted by "page source" (ARC-04) |
| **Animated image playback** | v2 | The page view decoder already detects animation (RDR-10) |
| **Additional themes, tablet two-pane layouts** | v2 | Theme tokens from M0 |
| **App lock (biometric)** | v1.x | `app.secureScreen` exists; add `app.lock` with an Android BiometricPrompt |
| **Plugin signing** | v1.x | Reserved `signature` field in the repo index (04 §1.3) |
| **Novel/text sources** | Not planned | Would need a separate reader |
| **iOS** | Not planned | The plugin runtime and native modules are Android-specific. JS/TS layers are kept platform-neutral where it costs nothing |

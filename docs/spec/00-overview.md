# 00 — Overview

## Vision
rnyomi is a free, ad-free, offline-capable manga reader for Android. It does not host content. Users add **plugins** that know how to read particular websites. They then browse those sites, save series to a personal **library**, read chapters in a fast and configurable reader, and **download** chapters for offline reading.

## Goals (v1)
1. **Reading first.** Opening a chapter and turning pages must feel instant. Budgets are in [06](06-non-functional.md).
2. **Pluggable sources.** New sites are supported by installing a plugin, with no app update needed.
3. **Safe by construction.** Plugins are third-party code. They run in an isolated JS engine and can only use a small, audited host API.
4. **Offline.** Everything in the library, including downloaded chapters, history and progress, works without a network connection.
5. **Private.** No accounts, telemetry, analytics or ads. Network traffic goes only to the sources and repos the user chose.
6. **Maintainable.** Contributors with no prior knowledge can build it from this spec alone, in TypeScript.

## Non-goals (v1)
- iOS, desktop or web builds.
- Hosting, mirroring or recommending content. rnyomi ships **no** repos or plugins pre-configured.
- Tracker sync, backup/restore, categories, the Updates feed and scheduled background updates. These are listed in [09-deferred.md](09-deferred.md).
- Novel or text reading. Image-based chapters only.
- Social features and comments.

## Target users
- **Regular readers** who follow 20–500 ongoing series across several sites and want one place to read them.
- **Commuters and offline readers** who download chapters ahead of time.
- **Plugin authors** who know JavaScript and want to add a site.

## Platform
- Android **8.0 (API 26)** and above. Target the latest stable SDK.
- Phones and tablets, in portrait and landscape. Foldables are supported through the normal resize handling.
- Distributed as an APK, sideloaded or through alternative stores. A Play Store build is not a v1 requirement.

## Top-level navigation
A bottom tab bar with four destinations:

| Tab | Purpose | Spec |
|---|---|---|
| Library | Saved series | [library.md](05-features/library.md) |
| Browse | Sources, plugins, global search | [browse.md](05-features/browse.md) |
| History | Recently read | [history.md](05-features/history.md) |
| More | Download queue, settings, about | [downloads.md](05-features/downloads.md), [settings.md](05-features/settings.md) |

The series page ([manga-details.md](05-features/manga-details.md)) and the reader ([reader.md](05-features/reader.md)) are pushed on top of any tab.

## Phases
| Phase | Content |
|---|---|
| v1 (this spec) | Library, browse and plugins, details, reader, downloads, history, local source, settings |
| v1.x | Categories, Updates feed, scheduled library updates, backup/restore |
| v2 | Tracker integrations, source migration, extra themes |

The detailed build order is in [07-milestones.md](07-milestones.md).

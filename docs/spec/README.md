# rnyomi — Product & Engineering Specification

> **rnyomi** is an Android manga reader built in React Native. The name is always written in lower case.
> It runs two kinds of source: its own sandboxed JS plugins and Mihon/Tachiyomi extension APKs (see [04](04-plugin-system.md) and [04b](04b-mihon-extensions.md)).
> Read [01-provenance.md](01-provenance.md) before contributing.

## Reading order

| # | Document | What it answers |
|---|---|---|
| 0 | [00-overview.md](00-overview.md) | What we are building, for whom, and what is out of scope |
| 1 | [01-provenance.md](01-provenance.md) | Where the code comes from, licences and attribution |
| 2 | [02-architecture.md](02-architecture.md) | Stack, layers, module boundaries, threading, errors |
| 3 | [03-data-model.md](03-data-model.md) | SQLite schema, sync rules, file layout |
| 4 | [04-plugin-system.md](04-plugin-system.md) | How content sources are packaged, installed, sandboxed and called |
| 4b | [04b-mihon-extensions.md](04b-mihon-extensions.md) | Running Mihon/Tachiyomi extension APKs |
| 5 | [05-features/](05-features/) | Behaviour of each user-facing feature |
| 6 | [06-non-functional.md](06-non-functional.md) | Performance, offline, accessibility, security, privacy |
| 7 | [07-milestones.md](07-milestones.md) | Build order and exit criteria |
| 8 | [08-acceptance.md](08-acceptance.md) | Every testable requirement, by ID |
| 9 | [09-deferred.md](09-deferred.md) | Features held back from v1 |
| A | [appendix/sample-plugin.md](appendix/sample-plugin.md) | A full reference plugin that exercises the plugin API |

### Feature documents

- [library.md](05-features/library.md): the user's saved series
- [browse.md](05-features/browse.md): repos, plugins, source catalogues, global search
- [manga-details.md](05-features/manga-details.md): series page and chapter list
- [reader.md](05-features/reader.md): the page viewer
- [downloads.md](05-features/downloads.md): offline storage of chapters
- [history.md](05-features/history.md): recently read
- [local-source.md](05-features/local-source.md): reading files already on the device
- [settings.md](05-features/settings.md): every user-visible preference in v1
- [translate.md](05-features/translate.md): AI translation of pages (TRN), with Claude or an OpenAI-compatible provider

## Conventions

- **Requirement IDs** look like `RDR-07`. Each one is defined once, in bold, in the document that owns it, and appears again in [08-acceptance.md](08-acceptance.md). Prefixes:
  `DAT` data model · `PLG` plugin system · `ARC` architecture · `LIB` library · `BRW` browse · `DET` manga details · `RDR` reader · `DL` downloads · `HIS` history · `LOC` local source · `SET` settings · `NFR` non-functional.
- **MUST / SHOULD / MAY** follow RFC 2119.
- Code blocks are **illustrative TypeScript** for contracts. They are not implementation.

## Glossary

| Term | Meaning |
|---|---|
| **Source** | A website or catalogue that provides series, chapters and page images. Each source has a stable `sourceId`. |
| **Plugin** | A sandboxed JavaScript bundle that implements one or more sources (see `04`). |
| **Repo** | A URL that serves a JSON index of plugins the user may install. |
| **Series** (*manga*) | One title from one source, identified by `(sourceId, url)`. The code calls it `manga` regardless of format (manga, manhwa, manhua, comic). |
| **Chapter** | One readable unit of a series, made of ordered pages. |
| **Page** | One image inside a chapter. |
| **Library** | The set of series the user has saved (`manga.inLibrary = 1`). |
| **Read progress** | Per chapter: `read` flag plus `lastPageRead`. |
| **Local source** | The built-in source that reads archives and image folders from device storage. `sourceId = "local"`. |
| **Host** | The rnyomi app, as seen from inside a plugin. |

Implementation progress, deviations and unverified items are tracked in [../STATUS.md](../STATUS.md).

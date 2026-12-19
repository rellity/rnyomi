# 01 — Provenance and Licensing

## History
rnyomi M0–M5 were built as a clean-room implementation: the spec described only observable behaviour, and Tachiyomi/Mihon code was not consulted. After M5 the project owner **retired the clean-room rule** so that rnyomi can run the large existing catalogue of Mihon/Tachiyomi extensions (for example the keiyoushi repo). Those extensions are compiled Android code written against Mihon's Kotlin source API, so the host must provide the same classes under the same names.

Everything written before that change is still original work. The previous protocol is kept in git history (`docs/spec/01-clean-room.md` before the "Mihon extension support" commit).

## What is reused
- **Mihon** (github.com/mihonapp/mihon), Apache-2.0: the extension source API (`eu.kanade.tachiyomi.source.*`), network helpers (`eu.kanade.tachiyomi.network.*`) and small utilities, vendored into `modules/rnyomi-mihon`. Parts of the extension loader and the repo index format follow Mihon's implementation.
- **keiyoushi** (github.com/keiyoushi/extensions-source), Apache-2.0: used as a reference for the API surface and library versions extensions expect. Their code is not copied.
- Third-party libraries pulled in as dependencies (OkHttp, Jsoup, kotlinx-serialization, Injekt, RxJava, QuickJS, androidx.preference) keep their own licences.

## Rules for contributors
1. Code copied or adapted from another project goes under a vendored root (see `tools/check-provenance.mjs`) and starts with `// Vendored from <owner>/<repo> (<licence>)`. If you changed it, add `// Modified for rnyomi: <what>` on the next line.
2. The upstream must be listed in [`NOTICE`](../../NOTICE), together with its licence.
3. Only Apache-2.0 or MIT code may be vendored. GPL code (for example from other forks) may not be copied.
4. CI runs `npm run check:provenance` (NFR-24) to enforce rules 1 and 2.
5. rnyomi keeps its own name, UI copy, icons and palette. It must not present itself as Mihon or Tachiyomi.

## Licensing
- rnyomi's own code is released into the **public domain** under the [Unlicense](../../LICENSE).
- Vendored files (the roots in `tools/check-provenance.mjs`) keep their upstream licence: Apache-2.0 for the Mihon code, with its text in [`LICENSES/Apache-2.0.txt`](../../LICENSES/Apache-2.0.txt) and attribution in [`NOTICE`](../../NOTICE). Redistributions of rnyomi must keep both.
- Dependencies keep their own licences (listed in `NOTICE`).
- Extensions are separate works distributed by repo owners. rnyomi does not distribute extensions or plugins.

## Content and legal posture
- rnyomi ships with **no** repos, plugins, extensions or content.
- On first use, the "Add repo" flow shows a notice that plugins and extensions are third-party code, and that users are responsible for what they install and access.
- Extension APKs are only loaded when their signing certificate matches the fingerprint published by the repo they were installed from, or the user explicitly trusts it.

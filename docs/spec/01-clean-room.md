# 01 — Clean-Room Protocol

## Provenance
rnyomi is functionally inspired by the open-source Android manga reader **Tachiyomi** and its community forks. This specification was written from:
- general knowledge of the manga-reader app category,
- what users can observe when using such apps (screens, workflows, settings that are visible to users),
- first-principles design for React Native and JavaScript.

It was **not** written from Tachiyomi's (or any fork's) source code, extension code, string resources, layouts, icons or other assets. None of those were consulted while writing it.

## Rules for contributors
1. **Work from this spec.** If the spec is silent or unclear, open a spec issue. Do not look up how another app's code does it.
2. **Do not read, copy, translate or port** source code, extension code, resource files, schemas or build files from Tachiyomi, its forks or its extensions. That includes "quick looks" for reference.
3. **Original identity.** Use the rnyomi name, original UI copy, original icons and illustrations, and an original colour palette. Do not reuse other apps' names, logos or distinctive artwork.
4. **Original plugin API.** The plugin contract in [04](04-plugin-system.md) is designed for JavaScript. Do not mirror the class names, method signatures or package structure of other projects' extension APIs, and do not use their identifiers in code or docs.
5. **Third-party libraries** may be used under their own licences (see "Licensing" below). Record each one in `THIRD_PARTY_NOTICES`.
6. **Contamination.** A contributor who has worked on Tachiyomi or fork **source code** should not implement the matching subsystem in rnyomi. They may review specs and write tests.
7. **Interop formats are the exception.** Public, documented file formats (ZIP/CBZ, ComicInfo.xml, image formats, JSON) are implemented from their public specifications.

## Spec hygiene
- Spec text must not contain identifiers that come from other projects' codebases. CI runs a check script that greps the spec and the source tree for a denylist of such identifiers. This file is the only allowed mention, and the denylist itself is kept in `tools/cleanroom-denylist.txt`.
- Behaviour descriptions are written as **user-observable outcomes**, for example "the chapter is marked read when the last page is shown". They are not written as implementation steps taken from elsewhere.

## Licensing
- rnyomi's licence is chosen by the project owner before the first release. The plan assumes **Apache-2.0** or **GPL-3.0**. The clean-room process does not depend on the choice.
- Plugins are separate works distributed by repo owners. rnyomi does not distribute plugins.

## Content and legal posture
- rnyomi ships with **no** repos, plugins or content.
- On first use, the "Add repo" flow shows a notice that plugins are third-party code, and that users are responsible for what they install and access.
- The app gives no instructions for reaching any particular site.

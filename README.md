# rnyomi

An Android manga reader built in React Native. It follows the spec in [`docs/spec/`](docs/spec/README.md). It can run Mihon/Tachiyomi extensions and contains Apache-2.0 code from Mihon; see [`docs/spec/01-provenance.md`](docs/spec/01-provenance.md) and [`NOTICE`](NOTICE).

**Status:** milestone **M0 (foundations)**. That covers the navigation shell, theming, the SQLite schema v1 with its migration runner and recovery screen, the settings registry and screens, lint layer rules and CI. See [`docs/spec/07-milestones.md`](docs/spec/07-milestones.md).

## Requirements

- Node 22 or later (unit tests use the built-in `node:sqlite`)
- Android SDK and JDK 17 to build and run the app

## Commands

| Command | What it does |
|---|---|
| `npm install` | Install dependencies |
| `npm run android` | Build and run a development build on a device or emulator (`expo run:android`) |
| `npm start` | Start Metro for an installed development build |
| `npm run prebuild` | Regenerate `android/` from `app.json`. The folder is generated and git-ignored |
| `npm run lint` | ESLint, including the ARC-01 layer rules |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Jest unit and component tests |
| `npm run check:provenance` | Attribution headers on vendored code (NFR-24) |
| `npm run check:trace` | Requirement-ID traceability between the spec, 08-acceptance and tests |
| `npm run ci` | All of the above checks, as run in GitHub Actions |

Use `npx expo install <pkg>` to add Expo-compatible packages. Without access to `api.expo.dev`, prefix it with `EXPO_OFFLINE=1`.

## Releases

`.github/workflows/release.yml` builds the release APK and publishes it on the repository's GitHub releases page as `v<version>`, taking the version from `app.json`. The app's *Check for updates* (More → About, SET-05) reads those releases.

1. Bump `version` in `app.json` (and `package.json`), and set `android.versionCode` to `major*10000 + minor*100 + patch`. `node tools/release-version.mjs` checks this.
2. Commit and push to `main`. A change to `app.json` on `main` starts the workflow, which creates the tag with the release. A version that is already released is skipped. Pushing a `v<version>` tag, or *Run workflow* on the Actions tab, also starts it.

The APK is signed with the Expo template key that prebuild writes, and the workflow refuses any other certificate, so each release installs over the one before.

## Layout

```
src/
  app/        composition root: bootstrap, navigation, recovery screen
  ui/         design system: theme tokens, primitives
  features/   screens and hooks per feature (only uses domain interfaces)
  domain/     pure TypeScript: entities, use cases, settings registry
  data/       SQLite (expo-sqlite + Drizzle), settings store, later plugins and downloads
  i18n/       i18next setup and English strings
tools/        CI scripts (denylist, traceability) and their tests
docs/spec/    the specification
```

Import rules (enforced by lint): `features → domain ← data`. Only `app/` wires `data/` into `features/`. Write requirement-tagged tests as `describe('@req XXX-NN …')`.

## Licence

rnyomi's own code is public domain under the [Unlicense](LICENSE): use it for anything, no conditions.

Vendored files keep their upstream licence. The Mihon code under `modules/rnyomi-mihon/android/src/main/java/{eu,tachiyomi,mihon}` is Apache-2.0 ([text](LICENSES/Apache-2.0.txt)), and [`NOTICE`](NOTICE) carries its attribution and the dependencies' licences. Keep both when you redistribute rnyomi.

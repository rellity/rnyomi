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

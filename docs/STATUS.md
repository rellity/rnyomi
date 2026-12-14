# Implementation status

This document records where the code stands against the spec in [docs/spec](spec/README.md): what each milestone delivered, where the implementation deviates from the spec, and what has **not** been verified. It is updated when each milestone is committed.

## Environment limits (apply to every milestone)
- No Android SDK is available in the build environment, so **no APK has been built and nothing has run on a device or emulator**. "Verified" below means one of these: unit/component tests under Jest, `tsc`, ESLint, a successful Metro bundle (`expo export --platform android`), or a successful `expo prebuild`.
- Requirements whose test level is **F** (performance), **M** (manual/device), **N** (native) or **E** (end-to-end on device) are therefore unverified unless noted. This includes NFR-01/02/05/08 and ARC-03/04.

## M1 — Plugin host
Delivered: QuickJS sandbox, host API, repos, install/update/uninstall, plugin UI. See commit `M1: plugin host…`.

Deviations (also recorded in [02-architecture.md](spec/02-architecture.md#runtime-deviations-in-v1) and [04-plugin-system.md](spec/04-plugin-system.md)):
- Plugins run on the JS thread (asm.js QuickJS), not on native threads (ARC-03, PLG-16).
- The private-network guard checks literal hosts only, with no DNS resolution (PLG-17).
- `followRedirects: false` may not be honoured by React Native's fetch.

## M2 — Browse, details, library
Delivered:
- `SourceGateway` (ARC-02), Sources tab, catalogue (popular/latest/search/filters, infinite scroll), global search.
- Series details (sort/filter sheet, selection, mark previous, resume FAB), chapter sync (DAT-06/07), details merge (PLG-10).
- Library (grid/list, sort/filter/display sheet, search, selection, refresh with progress/cancel/summary).
- WebView challenge screen (PLG-21), open-link resolver (ARC-06), startup GC (DAT-04, migration 0003).

Deviations and gaps:
- **LIB-09:** library refresh shows in-app progress and can be cancelled. There is **no system notification**, and the refresh **does not survive backgrounding** (that needs an Android foreground service). The downloads service planned for M4 is the place to host it.
- **ARC-06:** links open through the `rnyomi://open?url=…` deep link and the in-app *Open link* screen. An Android `ACTION_SEND` share target and `VIEW` intent filters for http(s) links are **not wired**, because they need native intent handling.
- **BRW-04:** long-press toggles the library with Undo, but there is **no haptic feedback** (`expo-haptics` is not added).
- **Lists** use `FlatList`, not FlashList. The scroll budgets (NFR-02/05) are unmeasured.
- **Covers** load by plain URL, without the source's image headers. Sites that require a `Referer` for covers will show the placeholder. Cover copying to `files/covers` (DAT-10) is not implemented yet.
- **DAT-05** (download index reconciliation) depends on downloads and is part of M4.
- **PLG-21 cookie sharing** relies on Android's shared cookie store between the WebView and React Native networking. This is unverified on a device.

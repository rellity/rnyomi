# Settings

## Purpose
This document lists every user-visible preference in v1, with its storage key, type and default. Values are stored JSON-encoded in the `setting` table (DAT). Feature documents own the meaning of each setting. This page is the registry.

- **SET-01** Every setting MUST have a typed definition in `src/domain/settings/registry.ts` (in `domain/` so that feature screens can use it under ARC-01) (key, type, default, allowed range or options). Reading a key that is not set returns the default. Writing a value that fails validation is rejected.
- **SET-02** Setting changes MUST be observable. Screens subscribed to a key re-render within one frame of the change.
- **SET-03** *Reset to defaults* (per section) deletes that section's keys from `setting` after confirmation.
- **SET-04** *Logs*, the last entry on the Settings screen, shows three logs kept on the device. Each can be copied or shared as one report, and cleared:
  - **Last crash:** the stack trace of the last uncaught exception (Kotlin or JS). It is written to `files/logs/crash.txt` before the process exits.
  - **rnyomi log:** JS `console.error`/`warn` output, fatal JS errors and native errors, in `files/logs/app.log` (rotated at 256 KB).
  - **Android log:** Android's system log (logcat) lines for rnyomi's own processes. This includes Mihon extension failures with their stack traces.

  The screen shows the last 400 lines of the selected log.
- **SET-05** *Check for updates* (More → About) asks the GitHub releases API for the latest release of `rellity/rnyomi` and compares its tag with the installed version (semver; a pre-release sorts before its release). If the release is newer, a dialog shows its version and notes, with *Later* and *Download*. *Download* opens the release's APK asset (or the release page when it has none) in the browser. With `app.checkUpdates` on, the same check runs once per launch and stays silent when it fails or finds nothing. With it off, rnyomi makes no update request unless the user taps *Check for updates* (NFR-20). Releases are built by `.github/workflows/release.yml` when a `v<version>` tag is pushed.
- **SET-06** *Install* in the update dialog (SET-05) downloads the release's APK inside rnyomi, into the app cache, and shows its progress on More → About (*Downloading 0.3.0… 42%*). It then opens Android's own package installer on it through a `content://` URI from expo-file-system's FileProvider, with `expo-intent-launcher`. The first time, Android asks the user to let rnyomi install apps (`REQUEST_INSTALL_PACKAGES`). If the installer is closed without installing, tapping *Check for updates* again reopens it without downloading again. A failed download can be retried the same way. Without an APK asset, it opens the release page in the browser. Downloaded APKs are deleted at the next start.
- **SET-07** *App lock.* With `app.lock` on, rnyomi starts locked. It locks again when it comes back from the background after at least `app.lockAfter` (immediately, 1, 5 or 15 minutes, or 1 hour). While locked, a full-screen cover hides the app and the device's own prompt opens at once (biometrics, with the device PIN, pattern or password as fallback, through `expo-local-authentication`). *Unlock* asks again after a failed or cancelled prompt. Leaving the app for the prompt itself doesn't count as going to the background. Turning `app.lock` on needs a device screen lock and asks for it once to confirm. Without one, or if the prompt is refused, the setting goes back off. Background work (downloads, scheduled refresh) is not affected. To keep the recent-apps preview hidden too, use `app.secureScreen = always`.

## Screen structure (More → Settings)

### General
| Key | Type | Default | Notes |
|---|---|---|---|
| `app.theme` | `system` \| `light` \| `dark` | `system` | |
| `app.pureBlackDark` | bool | false | AMOLED black backgrounds in dark mode |
| `app.language` | BCP-47 \| `system` | `system` | Per-app language (Android 13+ uses the system per-app locale API) |
| `app.dateFormat` | `system` \| `relative` \| pattern | `system` | |
| `app.secureScreen` | `never` \| `incognito` \| `always` | `never` | Sets FLAG_SECURE (blocks screenshots and recents preview) |
| `app.startTab` | `library` \| `updates` \| `browse` \| `history` | `library` | |
| `app.checkUpdates` | bool | false | Checks the project's GitHub releases for a new app version at launch (SET-05, NFR-20). Also on More → About |
| `app.lock` | bool | false | SET-07 |
| `app.lockAfter` | `immediately` \| `1m` \| `5m` \| `15m` \| `1h` | `immediately` | SET-07 |

### Library
| Key | Type | Default | Ref |
|---|---|---|---|
| `library.displayMode` | `compact`\|`comfortable`\|`cover`\|`list` | `compact` | LIB-01 |
| `library.columnsPortrait` / `library.columnsLandscape` | 0 (auto) \| 2–10 | 0 | |
| `library.sort` | `{by, desc}` | `{by:"title",desc:false}` | LIB-02 |
| `library.filter` | object | all ignore | LIB-03 |
| `library.badges` | `{unread, downloaded, local, lang}` | `{true,true,true,false}` | LIB-07 |
| `library.continueButton` | bool | true | |
| `library.showCount` | bool | true | |
| `library.refresh.skipCompleted` | bool | true | LIB-08 |
| `library.autoRefresh` | `off` \| `6h` \| `12h` \| `1d` \| `2d` \| `3d` \| `1w` | `off` | LIB-11 |
| `library.autoRefresh.wifiOnly` | bool | true | LIB-11 |
| `library.autoRefresh.charging` | bool | false | LIB-11 |

### Browse & sources
| Key | Type | Default | Ref |
|---|---|---|---|
| `browse.languages` | string[] | device lang + `multi` | BRW |
| `browse.showNsfw` | bool | false | PLG-08 |
| `browse.hideLocal` | bool | false | |
| `browse.repoRefreshHours` | int | 24 | PLG §1.1 |
| `browse.repoWarningAccepted` | bool | false | PLG-02. Internal: set when the third-party code warning is accepted; not shown on the settings screen, cleared by *Reset* |
| `browse.defaultRepoAdded` | bool | false | PLG-27. Internal: set once the rnyomi plugin repo has been added, so removing it sticks; not shown on the settings screen |

### Series details
| Key | Type | Default | Ref |
|---|---|---|---|
| `details.chapterSort` | `{by:"source"\|"number"\|"date", desc}` | `{by:"source",desc:false}` | DET-01 |
| `details.chapterFilter` | object | all ignore | DET-01 |
| `details.chapterDisplay` | `name` \| `number` | `name` | |
| `details.autoRefreshHours` | int 0–168 | 12 | DET-03 |
| `details.swipeRight` / `details.swipeLeft` | `read`\|`bookmark`\|`download`\|`none` | `read` / `bookmark` | |

### Reader
| Key | Type | Default | Ref |
|---|---|---|---|
| `reader.defaultMode` | mode id | `paged_ltr` | RDR-01 |
| `reader.fullscreen` | bool | true | |
| `reader.cutoutMode` | `fill` \| `avoid` | `avoid` | |
| `reader.showPageNumber` | bool | true | |
| `reader.tapLayout` | preset id | `default` | |
| `reader.tapInvert` | `none`\|`horizontal`\|`vertical`\|`both` | `none` | |
| `reader.showTapZonesOnOpen` | bool | true | |
| `reader.volumeKeys` / `reader.volumeKeysInvert` | bool | false / false | |
| `reader.scaleType` | see reader | `fit_screen` | |
| `reader.zoomStart` | `auto`\|`left`\|`right`\|`center` | `auto` | |
| `reader.cropBorders` | bool | false | |
| `reader.webtoonSidePadding` | int 0–25 | 0 | |
| `reader.background` | `black`\|`gray`\|`white`\|`auto` | `black` | |
| `reader.keepScreenOn` | bool | true | |
| `reader.orientation` | `system`\|`portrait`\|`landscape`\|`locked` | `system` | |
| `reader.dualPageSplit` | `off` \| `auto` | `off` | |
| `reader.brightness` | `{enabled, value: -75..100}` | `{false,0}` | |
| `reader.colorFilter` | `{enabled, rgba, blend}` | disabled | |
| `reader.grayscale` / `reader.invert` | bool | false | |
| `reader.preloadCount` | int 2–10 | 5 | RDR-08 |
| `reader.cacheSizeMb` | 64 / 128 / 256 / 512 / 1024 | 256 | |
| `reader.skipRead` / `reader.skipFiltered` | bool | false / true | RDR-17 |
| `reader.incognito` | bool | false | RDR-13 |

### Downloads
| Key | Type | Default | Ref |
|---|---|---|---|
| `downloads.location` | `appSpecific` \| SAF URI | `appSpecific` | |
| `downloads.saveAsCbz` | bool | false | DL-04 |
| `downloads.writeComicInfo` | bool | true | DL-04 |
| `downloads.wifiOnly` | bool | false | |
| `downloads.concurrentSources` | int 1–5 | 2 | DL-03 |
| `downloads.pagesPerChapter` | int 1–6 | 3 | DL-03 |
| `downloads.deleteAfterRead` | `off`\|`last`\|`secondLast` | `off` | DL-09 |
| `downloads.keepBookmarked` | bool | true | DL-09 |
| `downloads.autoDownloadNew` | bool | false | LIB-10 |
| `downloads.downloadAhead` | 0 \| 2 \| 3 \| 5 \| 10 | 0 | |

### Local source
| Key | Type | Default |
|---|---|---|
| `local.folders` | SAF URI[] | [] |

### Translation (AI)
| Key | Type | Default | Ref |
|---|---|---|---|
| `translate.provider` | `anthropic` \| `openrouter` \| `nanogpt` \| `arli` \| `openai` \| `custom` | `anthropic` | TRN-05 |
| `translate.claudeModel` | `claude-opus-5-5` \| `claude-sonnet-5-5` \| `claude-haiku-5-5` | `claude-opus-5-5` | TRN-05 |
| `translate.model` | string | `` | TRN-05, model id for OpenAI-compatible providers |
| `translate.baseUrl` | string | `` | TRN-05, overrides the provider's base URL (required for `custom`) |
| `translate.target` | `en` \| `fil` \| `es` \| `pt` \| `fr` \| `de` \| `it` \| `id` \| `vi` \| `th` \| `ru` \| `ja` \| `ko` \| `zh` | `en` | TRN-02 |
| `translate.sfx` | bool | false | TRN-02, translate sound effects too |
| `translate.spentUsd` | number | 0 | TRN-05. Internal: running estimate of Claude spending; not shown as a setting |

API keys are not settings: each provider's key is kept in the device's secure store (Android Keystore), never in the database or backups.

### Advanced
Actions (not stored values): *Clear image cache* (shows the size), *Clear all cookies*, *Clear WebView data*, *Clean up orphaned series* (DAT-04, run now), *Reindex downloads* (DAT-05, run now), *Export database* (copy of `rnyomi.db`), *Show app logs*. Plus the stored setting `advanced.userAgent` (string, empty = the built-in browser `User-Agent`, PLG-18).

### About
Version, licence, open-source licences (`THIRD_PARTY_NOTICES`), the spec version this build implements, and the link to the project repository.

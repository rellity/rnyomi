# Browse

## Purpose
Browse is where users manage repos and plugins, open a source's catalogue, and search across sources.

## User stories
- I can add a repo URL and see the plugins it offers.
- I can install, update and uninstall plugins, and see which ones need updates.
- I can open a source and browse its popular and latest series, or search it with filters.
- I can search every source at once.
- I can pin the sources I use most.

## Screen: Browse (tab) — two top tabs: **Sources** | **Plugins**

### Sources tab
- Sections: **Pinned**, **Recently used** (last 5, by `source.lastUsedAt`), and then **All** grouped by language. The device locale comes first, then `multi`, then the others alphabetically. *Local files* is always listed (it can be hidden in settings).
- Each row shows the icon, name, language and a *Latest* text button (shown only when `supportsLatest`). Tapping the row opens the catalogue in *Popular*. Long-press offers *Pin/Unpin* and *Source settings*.
- A language visibility filter (overflow → *Languages*) hides whole language groups. Setting: `browse.languages`, default = device language + `multi`.
- **BRW-01** Sources whose plugin is disabled, incompatible or uninstalled MUST NOT appear in the Sources tab.
- The top bar has a search action that opens **Global search**.

**Empty state** (no plugins installed): the text "No sources yet. Add a repo and install plugins to start browsing." and the button *Go to Plugins*.

### Plugins tab
- Sections: **Updates available (n)** with *Update all*; **Installed**; **Available**, grouped by language and filtered by `browse.languages` and NSFW (PLG-08); **Incompatible / failed**.
- Row: icon, name, version, language, NSFW tag, repo name, and a trailing action (*Install* / *Update* / *Open* / spinner with % while installing).
- Tapping an installed plugin opens **Plugin details**: version, repo, id, source list (each with a *Settings* button), an *Enabled* toggle, *Uninstall*, *Show logs* and *Clear cookies for this source's domain*.
- Overflow → **Repos**: a list of repos (name, URL, last fetch or error) with *Add repo* and swipe/long-press *Remove*.
  - Removing a repo does **not** uninstall its plugins. They stay installed but no longer get updates, and are labelled "Repo removed".
- Pull-to-refresh fetches all repos again.
- **BRW-02** The Browse tab icon MUST show a badge with the number of plugin updates available.

### States
Fetching repos shows a linear progress bar while keeping the cached list visible. If a repo fails, it gets an inline error row ("Couldn't load <repo>: <reason>", *Retry*) and the other repos still render.

## Screen: Source catalogue
Top bar: source name, a search field (collapsed into an icon), a display-mode toggle (grid/list, shared with library display settings), and overflow (*Open in WebView*, *Source settings*).

Chips under the bar: **Popular** | **Latest** (if supported) | **Filters** (opens the filter sheet; it shows a dot when filters are not at their defaults).

- **BRW-03** The grid uses infinite scroll. The next page is requested when the user is within 2 screen-heights of the end and `hasNextPage` is true. Duplicate `url`s across pages are skipped. A footer shows a spinner, or an error with *Retry* for that page only.
- **BRW-04** Items already in the library show a "In library" badge and are dimmed to 60 % opacity. Long-press toggles add/remove from library, with haptic feedback and a snackbar that has *Undo*.
- **BRW-05** Submitting a query or applying filters switches to *search* mode and resets to page 1. Clearing the query while the filters are at their defaults returns to *Popular*.
- Opening the catalogue sets `source.lastUsedAt = now`.
- Tap → series details. The `manga` row is upserted from the `MangaRef` (DAT-03), so details can render title and cover immediately.

**States:** skeleton grid; empty ("No results"); error, with the full-screen PLG-25 mapping, *Retry*, and *Open in WebView* for `CHALLENGE`/`LOGIN_REQUIRED`.

## Screen: Global search
- One query runs against every visible source (BRW-01 plus the language filter). Pinned sources run first, then the rest, at most **5 sources at a time**.
- Results show as one horizontal carousel per source: the source header, then up to 10 results with a *See all* button that opens that source's catalogue with the query. Per-source states: spinner, "No results", or an error chip ("Failed: <code>") with tap to retry.
- Filter chip: *Has results only*. Toggle: *Pinned sources only*.
- **BRW-06** Global search MUST be cancellable. Changing the query or leaving the screen cancels in-flight calls (PLG-16) and discards their results.
- **BRW-07** Results that match a library series (same `sourceId` + `url`) show the "In library" badge, as in BRW-04.

## Source settings screen
Renders the plugin's `getPreferences()` (PLG-13), then the standard host items: *Clear cookies for this source*, *Show logs*, and *Open in WebView*.

## Data touched
`repo`, `plugin`, `source`, `source_pref`, `manga` (upsert), `setting`.

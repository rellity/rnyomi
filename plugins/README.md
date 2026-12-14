# rnyomi plugins

Plugins written for rnyomi (host API 1.0.0, see `docs/spec/04-plugin-system.md`). Each folder has:

- `plugin.json`: the repo listing (id, name, version, language, NSFW flag, sources).
- the bundle named by `bundle`: the plugin's JavaScript.

They ship inside the app as the **rnyomi built-in repo** (`https://plugins.rnyomi.invalid/index.json`,
offered on Browse → Plugins → Add repo). The app serves that address from its own bundle and never
fetches it, so the plugin is installed and hash-checked like one from any other repo.

After editing a plugin, bump its `version` in `plugin.json` and the bundle's `meta()`, then run:

```
node tools/build-builtin-plugins.mjs
```

which regenerates `src/data/plugins/builtin/catalog.generated.ts` (repo index with sha256 and the
bundles). CI fails if the generated file is out of date.

| Plugin | Site | Notes |
|---|---|---|
| `nhentai` | nhentai.net | NSFW (shown only with *Show NSFW sources* on). Uses the site's API v2. Popular, latest, search with sort, language and tag filters, gallery numbers, links. Optional API key (source settings) raises the API's rate limits (anonymous: 15 listings and 20 galleries a minute). |

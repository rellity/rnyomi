# Appendix A — Reference Plugin: "Example Comics"

A complete plugin for a **fictional** site, `https://example-comics.test`, which is served in tests by the `mock-source` fixture ([08](../08-acceptance.md)). It uses every `Source` method and the main host APIs, which shows that the contract in [04](../04-plugin-system.md) is complete. Plugin authors can copy it as a template.

## Mock site shape (served by `mock-source`)
| URL | Content |
|---|---|
| `/popular?page=N` | HTML grid: `div.card > a[href=/series/<slug>] > img[data-src]` + `h3.title`; `a.next` present if more pages |
| `/latest?page=N` | Same markup |
| `/search?q=…&genre=…&status=…&sort=…&order=asc\|desc&page=N` | Same markup |
| `/series/<slug>` | `h1`, `.author`, `.artist`, `.status`, `.genres a`, `.synopsis`, `img.cover` |
| `/api/series/<slug>/chapters` | JSON `[{id, title, num, vol, group, date}]` newest first |
| `/read/<chapterId>` | HTML with `<script id="pages" type="application/json">{"pages":[{"u":"…","t":"tiles"}]}</script>` |
| `/img/…` | Images; requires `Referer: https://example-comics.test/`; some are 4×4 tile-scrambled with order in query `?o=` |

## Repo index entry
```json
{
  "id": "test.example.comics",
  "name": "Example Comics",
  "version": "1.0.0",
  "apiVersion": "1.0.0",
  "lang": "en",
  "nsfw": false,
  "bundleUrl": "example-comics-1.0.0.js",
  "sha256": "<computed at build>",
  "sources": [{ "key": "en", "name": "Example Comics", "lang": "en" }]
}
```

## Bundle (`example-comics-1.0.0.js`)
```js
"use strict";

const BASE = "https://example-comics.test";

function parseGrid(html) {
  const doc = host.html.parse(html, BASE);
  const items = doc.select("div.card").map((card) => {
    const a = card.selectFirst("a");
    const img = card.selectFirst("img");
    return {
      url: a ? a.attr("href") : "",               // site-relative path is our opaque key
      title: card.selectFirst("h3.title")?.text() ?? "",
      coverUrl: img ? img.absUrl("data-src") ?? undefined : undefined,
    };
  });
  return { items, hasNextPage: doc.selectFirst("a.next") !== null };
}

async function get(path, extra) {
  const res = await host.http.request({ url: host.url.resolve(BASE, path), ...extra });
  if (res.status === 404) throw new host.PluginError("NOT_FOUND");
  if (res.status === 429) throw new host.PluginError("RATE_LIMITED");
  if (res.status >= 400) throw new host.PluginError("HTTP", `status ${res.status}`);
  return res;
}

const STATUS = { Ongoing: "ongoing", Completed: "completed", Hiatus: "hiatus", Cancelled: "cancelled" };

function createExampleSource() {
  const showGroup = host.prefs.get("showGroupInName") === true;

  return {
    getHeaders() {
      return { Referer: BASE + "/" };
    },

    async getPopular(page) {
      return parseGrid((await get(`/popular?page=${page}`)).body);
    },

    async getLatest(page) {
      return parseGrid((await get(`/latest?page=${page}`)).body);
    },

    getFilters() {
      return [
        { type: "header", name: "Narrow results" },
        { type: "select", key: "status", name: "Status",
          options: [{ value: "", label: "Any" }, { value: "ongoing", label: "Ongoing" }, { value: "completed", label: "Completed" }],
          default: "" },
        { type: "group", key: "genre", name: "Genres", children: [
          { type: "tristate", key: "action", name: "Action" },
          { type: "tristate", key: "comedy", name: "Comedy" },
          { type: "tristate", key: "drama",  name: "Drama"  },
        ]},
        { type: "separator" },
        { type: "sort", key: "sort", name: "Sort by",
          options: [{ value: "views", label: "Popularity" }, { value: "updated", label: "Last updated" }, { value: "title", label: "Title" }],
          default: { value: "views", ascending: false } },
      ];
    },

    async search(query, page, filters) {
      const q = { q: [query], page: [String(page)] };
      for (const f of filters) {
        if (f.key === "status" && f.value) q.status = [f.value];
        if (f.key === "sort") { q.sort = [f.value.value]; q.order = [f.value.ascending ? "asc" : "desc"]; }
        if (f.key === "genre") {
          q.genre = f.value.filter((g) => g.value === "include").map((g) => g.key);
          q.exclude = f.value.filter((g) => g.value === "exclude").map((g) => g.key);
        }
      }
      const url = host.url.build({ base: BASE, path: "/search", query: q });
      return parseGrid((await get(url)).body);
    },

    async getMangaDetails(manga) {
      const doc = host.html.parse((await get(manga.url)).body, BASE);
      return {
        title: doc.selectFirst("h1")?.text(),
        author: doc.selectFirst(".author")?.text(),
        artist: doc.selectFirst(".artist")?.text(),
        description: doc.selectFirst(".synopsis")?.text(),
        genres: doc.select(".genres a").map((n) => n.text()),
        status: STATUS[doc.selectFirst(".status")?.text() ?? ""] ?? "unknown",
        coverUrl: doc.selectFirst("img.cover")?.absUrl("src") ?? undefined,
      };
    },

    async getChapters(manga) {
      const slug = manga.url.split("/").pop();
      const res = await get(`/api/series/${slug}/chapters`, { responseType: "json" });
      if (!Array.isArray(res.body)) throw new host.PluginError("PARSE", "chapters not an array");
      return res.body.map((c) => ({
        url: `/read/${c.id}`,
        name: showGroup && c.group ? `${c.title} [${c.group}]` : c.title,
        number: typeof c.num === "number" ? c.num : undefined,
        volume: typeof c.vol === "number" ? c.vol : undefined,
        scanlator: c.group || undefined,
        uploadDate: Date.parse(c.date) || undefined,
      }));
    },

    async getPages(chapter) {
      const doc = host.html.parse((await get(chapter.url)).body, BASE);
      const script = doc.selectFirst("script#pages");
      if (!script) throw new host.PluginError("PARSE", "no page data");
      const data = JSON.parse(script.html());
      return data.pages.map((p, index) => {
        const imageUrl = host.url.resolve(BASE, p.u);
        const page = { index, imageUrl };
        if (p.t === "tiles") {
          const order = host.url.parse(imageUrl).query.o?.[0]?.split(",").map(Number) ?? [];
          page.transform = { type: "tiles", cols: 4, rows: 4, order };
        }
        return page;
      });
    },

    // Shown for completeness; this site needs no lazy resolution.
    async resolvePage(page) {
      return { imageUrl: page.imageUrl };
    },

    async getImageRequest(page) {
      return { url: page.imageUrl, headers: { Referer: BASE + "/", Accept: "image/avif,image/webp,*/*" } };
    },

    getPreferences() {
      return [
        { type: "switch", key: "showGroupInName", title: "Show group in chapter name", default: false },
      ];
    },

    async resolveUrl(url) {
      const u = host.url.parse(url);
      if (u.host !== "example-comics.test") return null;
      if (u.path.startsWith("/series/")) return { type: "manga", manga: { url: u.path } };
      return null; // chapter deep links not supported by this site
    },

    getWebUrl(manga) {
      return BASE + manga.url;
    },
  };
}

globalThis.plugin = {
  meta() {
    return {
      id: "test.example.comics",
      version: "1.0.0",
      apiVersion: "1.0.0",
      sources: [{ key: "en", name: "Example Comics", lang: "en", baseUrl: BASE, supportsLatest: true }],
    };
  },
  createSource(key) {
    if (key !== "en") throw new host.PluginError("UNSUPPORTED", `unknown source key ${key}`);
    return createExampleSource();
  },
};
```

## Coverage checklist
| Contract item (04) | Used above |
|---|---|
| `meta`, `createSource` | ✔ |
| `getPopular`, `getLatest`, `search`, `getFilters` (header, select, group/tristate, separator, sort) | ✔ |
| `getMangaDetails`, `getChapters`, `getPages`, `resolvePage`, `getImageRequest` | ✔ |
| `getHeaders`, `getPreferences`, `resolveUrl`, `getWebUrl` | ✔ |
| `host.http.request` (text + json), `host.html.parse` (`select`, `selectFirst`, `text`, `attr`, `absUrl`, `html`) | ✔ |
| `host.url.resolve/parse/build`, `host.prefs.get`, `host.PluginError` | ✔ |
| Image transform `tiles` | ✔ |
| Not exercised here (covered by host tests): `crypto`, `encoding`, `sleep`, `env`, `log`, `text`/`checkbox` filters, `xor`/`aes` transforms | — |

## Expected `rnyomi-plugin-test` run
```
✔ meta matches index
✔ popular p1: 24 items, hasNextPage
✔ latest  p1: 24 items
✔ search "star" + filters → query string contains genre=action&exclude=drama&sort=updated&order=desc
✔ details: all fields valid
✔ chapters: 5000, unique urls, numbers parsed
✔ pages: 18, 4 with tiles transform → descrambled image matches golden
✔ resolveUrl(/series/star-voyage) → manga
```

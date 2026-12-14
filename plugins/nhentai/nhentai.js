/* global host */
// rnyomi plugin for nhentai.net (host API 1.0.0). Adult content: marked NSFW, so it only
// shows when Settings → Browse → Show NSFW sources is on.
//
// Listings come from the site's gallery cards; details and pages from the gallery JSON the
// site embeds in each gallery page (window._gallery), with /api/gallery/<id> as a fallback.
"use strict";

const BASE = "https://nhentai.net";
const VERSION = "1.0.0";
const EXT = { j: "jpg", p: "png", g: "gif", w: "webp" };
const LANGS = [
  { value: "", label: "Any" },
  { value: "english", label: "English" },
  { value: "japanese", label: "Japanese" },
  { value: "chinese", label: "Chinese" },
];
const SORTS = [
  { value: "popular", label: "Popular: all time" },
  { value: "popular-month", label: "Popular: month" },
  { value: "popular-week", label: "Popular: week" },
  { value: "popular-today", label: "Popular: today" },
  { value: "date", label: "Recent" },
];

async function get(url, extra) {
  const res = await host.http.request({ url: host.url.resolve(BASE, url), headers: { Referer: BASE + "/" }, ...extra });
  if (res.status === 404) throw new host.PluginError("NOT_FOUND");
  if (res.status === 429) throw new host.PluginError("RATE_LIMITED");
  if (res.status >= 400) throw new host.PluginError("HTTP", `status ${res.status} for ${url}`);
  return res;
}

/** Gallery cards of a listing page; `skipPopular` drops the homepage's "Popular now" row. */
function parseCards(html, skipPopular) {
  const doc = host.html.parse(html, BASE);
  const containers = doc.select(".index-container").filter((c) => !(skipPopular && c.is(".index-popular")));
  const cards = containers.length ? containers.flatMap((c) => c.select(".gallery")) : doc.select(".gallery");
  const items = [];
  for (const card of cards) {
    const a = card.selectFirst("a.cover") || card.selectFirst("a");
    const href = a ? a.attr("href") : null;
    const id = href && /\/g\/(\d+)/.exec(href);
    if (!id) continue;
    const img = card.selectFirst("img");
    const cover = img ? img.absUrl("data-src") || img.absUrl("src") : null;
    const title = (card.selectFirst(".caption") || a).text();
    items.push({ url: `/g/${id[1]}/`, title, ...(cover && /^https?:/.test(cover) ? { coverUrl: cover } : {}) });
  }
  const hasNextPage = doc.selectFirst(".pagination a.next") !== null;
  return { items, hasNextPage };
}

function galleryId(url) {
  const m = /\/g\/(\d+)/.exec(url) || /^(\d+)$/.exec(url);
  if (!m) throw new host.PluginError("NOT_FOUND", `not a gallery: ${url}`);
  return m[1];
}

/** window._gallery = JSON.parse("…") in a gallery page, else null. */
function embeddedGallery(html) {
  const m = /window\._gallery\s*=\s*JSON\.parse\(\s*"((?:[^"\\]|\\.)*)"\s*\)/.exec(html);
  if (!m) return null;
  try {
    return JSON.parse(JSON.parse('"' + m[1] + '"'));
  } catch (e) {
    host.log("warn", "embedded gallery JSON did not parse", String(e));
    return null;
  }
}

/** Image host the site serves this gallery from ("i3.nhentai.net"), read off a page thumbnail. */
function imageHost(html) {
  const m = /https?:\/\/t(\d*)\.nhentai\.net\/galleries\//.exec(html);
  return m ? `i${m[1]}.nhentai.net` : "i.nhentai.net";
}

function thumbHost(html) {
  const m = /https?:\/\/(t\d*\.nhentai\.net)\/galleries\//.exec(html);
  return m ? m[1] : "t.nhentai.net";
}

async function loadGallery(id) {
  const res = await get(`/g/${id}/`);
  const html = String(res.body);
  let gallery = embeddedGallery(html);
  if (!gallery) {
    const api = await get(`/api/gallery/${id}`, { responseType: "json" });
    gallery = api.body;
  }
  if (!gallery || !gallery.images || !Array.isArray(gallery.images.pages)) throw new host.PluginError("PARSE", "no gallery data");
  return { gallery, images: imageHost(html), thumbs: thumbHost(html) };
}

function pickTitle(g, display) {
  const t = g.title || {};
  if (display === "japanese") return t.japanese || t.english || t.pretty || String(g.id);
  if (display === "pretty") return t.pretty || t.english || String(g.id);
  return t.english || t.pretty || t.japanese || String(g.id);
}

function tagNames(g, type) {
  return (g.tags || []).filter((t) => t.type === type).map((t) => t.name);
}

function createSource() {
  const language = String(host.prefs.get("language") ?? "");
  const display = String(host.prefs.get("title") ?? "english");

  /** Search terms: the query, the language, included and excluded tags. */
  function terms(query, filters) {
    const out = [];
    const q = query.trim();
    if (q) out.push(q);
    let lang = language;
    let sort = "";
    for (const f of filters) {
      if (f.key === "language" && typeof f.value === "string") lang = f.value || lang;
      if (f.key === "sort" && typeof f.value === "string") sort = f.value;
      if (f.key === "tags" && typeof f.value === "string") {
        for (const raw of f.value.split(",")) {
          const tag = raw.trim();
          if (!tag) continue;
          const exclude = tag.startsWith("-");
          const name = exclude ? tag.slice(1).trim() : tag;
          if (name) out.push(`${exclude ? "-" : ""}tag:"${name}"`);
        }
      }
    }
    if (lang) out.push(`language:${lang}`);
    return { q: out.join(" "), sort };
  }

  async function search(q, sort, page) {
    const url = host.url.build({ base: BASE, path: "/search/", query: { q: q || '""', ...(sort ? { sort } : {}), page: String(page) } });
    return parseCards(String((await get(url)).body), false);
  }

  return {
    getHeaders() {
      return { Referer: BASE + "/" };
    },
    async getPopular(page) {
      return search(terms("", []).q, "popular-week", page);
    },
    async getLatest(page) {
      if (language) return search(terms("", []).q, "date", page);
      return parseCards(String((await get(`/?page=${page}`)).body), true);
    },
    getFilters() {
      return [
        { type: "select", key: "sort", name: "Sort", options: SORTS, default: "popular" },
        { type: "select", key: "language", name: "Language", options: LANGS, default: "" },
        { type: "text", key: "tags", name: "Tags", placeholder: "e.g. full color, -yaoi" },
      ];
    },
    async search(query, page, filters) {
      // A bare gallery number opens that gallery.
      if (/^#?\d{1,7}$/.test(query.trim())) {
        const id = query.trim().replace("#", "");
        const { gallery, thumbs } = await loadGallery(id);
        const cover = gallery.images.cover;
        return {
          items: [{ url: `/g/${id}/`, title: pickTitle(gallery, display), ...(cover ? { coverUrl: `https://${thumbs}/galleries/${gallery.media_id}/thumb.${EXT[cover.t] || "jpg"}` } : {}) }],
          hasNextPage: false,
        };
      }
      const t = terms(query, filters);
      return search(t.q, t.sort || "popular", page);
    },
    async getMangaDetails(manga) {
      const { gallery: g, thumbs } = await loadGallery(galleryId(manga.url));
      const artists = tagNames(g, "artist");
      const groups = tagNames(g, "group");
      const lines = [
        g.title && g.title.japanese && display !== "japanese" ? g.title.japanese : null,
        `#${g.id} · ${g.num_pages ?? g.images.pages.length} pages${g.num_favorites ? ` · ${g.num_favorites} favourites` : ""}`,
        tagNames(g, "parody").length ? `Parodies: ${tagNames(g, "parody").join(", ")}` : null,
        tagNames(g, "character").length ? `Characters: ${tagNames(g, "character").join(", ")}` : null,
        tagNames(g, "language").length ? `Languages: ${tagNames(g, "language").join(", ")}` : null,
        tagNames(g, "category").length ? `Category: ${tagNames(g, "category").join(", ")}` : null,
      ].filter(Boolean);
      const cover = g.images.cover;
      return {
        title: pickTitle(g, display),
        artist: artists.join(", ") || undefined,
        author: (groups.length ? groups : artists).join(", ") || undefined,
        description: lines.join("\n"),
        genres: tagNames(g, "tag"),
        status: "completed",
        ...(cover ? { coverUrl: `https://${thumbs}/galleries/${g.media_id}/cover.${EXT[cover.t] || "jpg"}` } : {}),
      };
    },
    async getChapters(manga) {
      const { gallery: g } = await loadGallery(galleryId(manga.url));
      return [
        {
          url: `/g/${g.id}/`,
          name: "Chapter",
          number: 1,
          ...(g.scanlator ? { scanlator: g.scanlator } : {}),
          ...(g.upload_date ? { uploadDate: g.upload_date * 1000 } : {}),
        },
      ];
    },
    async getPages(chapter) {
      const { gallery: g, images } = await loadGallery(galleryId(chapter.url));
      return g.images.pages.map((p, index) => ({
        index,
        imageUrl: `https://${images}/galleries/${g.media_id}/${index + 1}.${EXT[p.t] || "jpg"}`,
      }));
    },
    getPreferences() {
      return [
        { type: "list", key: "language", title: "Language for Popular and Latest", options: LANGS, default: "" },
        {
          type: "list",
          key: "title",
          title: "Title shown",
          options: [
            { value: "english", label: "English" },
            { value: "japanese", label: "Japanese" },
            { value: "pretty", label: "Short" },
          ],
          default: "english",
        },
      ];
    },
    async resolveUrl(url) {
      const u = host.url.parse(url);
      if (!/(^|\.)nhentai\.net$/.test(u.host)) return null;
      const m = /^\/g\/(\d+)/.exec(u.path);
      return m ? { type: "manga", manga: { url: `/g/${m[1]}/` } } : null;
    },
    getWebUrl(manga) {
      return BASE + manga.url;
    },
  };
}

globalThis.plugin = {
  meta() {
    return {
      id: "dev.rnyomi.nhentai",
      version: VERSION,
      apiVersion: "1.0.0",
      sources: [{ key: "all", name: "nhentai", lang: "multi", baseUrl: BASE, supportsLatest: true }],
    };
  },
  createSource(key) {
    if (key !== "all") throw new host.PluginError("UNSUPPORTED", `unknown source key ${key}`);
    return createSource();
  },
};

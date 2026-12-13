/**
 * In-process "mock-source" fixture (docs/spec/appendix/sample-plugin.md): a fake
 * fetch that serves the fictional example-comics.test site, a plugin repo and
 * the reference plugin bundle. No sockets, so it runs in any Jest environment.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { utf8Encode } from '../host/encoding';
import { sha256Bytes } from '../host/crypto';

export const SITE = 'https://example-comics.test';
export const REPO = 'https://repo.example-comics.test';
export const REPO_INDEX_URL = `${REPO}/index.json`;
export const PLUGIN_ID = 'test.example.comics';
export const SOURCE_ID = `${PLUGIN_ID}/en`;

const BUNDLE_TEMPLATE = readFileSync(join(__dirname, '../../../../test-fixtures/plugins/example-comics.js'), 'utf8');

export function exampleBundle(version = '1.0.0', base = SITE): string {
  return BUNDLE_TEMPLATE.split('__BASE__').join(base).split('__VERSION__').join(version);
}

export const sha256Hex = (text: string) => sha256Bytes(utf8Encode(text));

export interface SeriesFixture {
  slug: string;
  title: string;
  status: string;
  genres: string[];
  chapters: { id: string; title: string; num: number; vol?: number; group?: string; date: string }[];
}

const SERIES: SeriesFixture[] = Array.from({ length: 30 }, (_, i) => ({
  slug: `series-${i + 1}`,
  title: `Series ${i + 1}`,
  status: i % 3 === 0 ? 'Completed' : 'Ongoing',
  genres: i % 2 === 0 ? ['action', 'drama'] : ['comedy'],
  chapters: Array.from({ length: 3 }, (_, c) => ({
    id: `s${i + 1}c${3 - c}`,
    title: `Chapter ${3 - c}`,
    num: 3 - c,
    vol: 1,
    group: c === 0 ? 'Team A' : '',
    date: `2026-0${3 - c}-01T00:00:00Z`,
  })),
}));

const PAGE_SIZE = 12;

function grid(list: SeriesFixture[], page: number): string {
  const slice = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const cards = slice
    .map(
      (s) =>
        `<div class="card"><a href="/series/${s.slug}"><img data-src="/covers/${s.slug}.jpg"></a><h3 class="title">${s.title}</h3></div>`,
    )
    .join('\n');
  const next = page * PAGE_SIZE < list.length ? `<a class="next" href="?page=${page + 1}">Next</a>` : '';
  return `<!doctype html><html><body><main>${cards}</main>${next}</body></html>`;
}

export interface MockResponseInit {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
}

export function mockResponse(url: string, init: MockResponseInit = {}): Response {
  const bytes = typeof init.body === 'string' ? utf8Encode(init.body) : (init.body ?? new Uint8Array());
  const headers = new Map(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  const status = init.status ?? 200;
  return {
    url,
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (k: string) => headers.get(k.toLowerCase()) ?? null,
      forEach: (cb: (v: string, k: string) => void) => headers.forEach((v, k) => cb(v, k)),
    },
    arrayBuffer: async () => bytes.slice().buffer,
    text: async () => (typeof init.body === 'string' ? init.body : ''),
  } as unknown as Response;
}

export interface RequestLog {
  url: string;
  method: string;
  headers: Record<string, string>;
}

export interface MockSite {
  fetch: typeof fetch;
  requests: RequestLog[];
  /** Repo index served at REPO_INDEX_URL; mutate to simulate repo changes. */
  repoPlugins: Record<string, unknown>[];
  /** Bundles served under REPO, keyed by file name. */
  bundles: Map<string, string>;
  /** Override a route: return a response to short-circuit the default site. */
  override: ((url: URL) => MockResponseInit | undefined) | null;
  publish(version: string, extra?: Record<string, unknown>): void;
}

export function createMockSite(): MockSite {
  const site: MockSite = {
    requests: [],
    repoPlugins: [],
    bundles: new Map(),
    override: null,
    publish(version, extra = {}) {
      const file = `example-comics-${version}.js`;
      const bundle = exampleBundle(version);
      site.bundles.set(file, bundle);
      site.repoPlugins = site.repoPlugins.filter((p) => p.id !== PLUGIN_ID);
      site.repoPlugins.push({
        id: PLUGIN_ID,
        name: 'Example Comics',
        version,
        apiVersion: '1.0.0',
        lang: 'en',
        nsfw: false,
        bundleUrl: file,
        sha256: sha256Hex(bundle),
        sources: [{ key: 'en', name: 'Example Comics', lang: 'en' }],
        ...extra,
      });
    },
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      const headers: Record<string, string> = {};
      const h = init?.headers;
      if (h && typeof h === 'object' && !Array.isArray(h) && !(h instanceof Headers)) {
        for (const [k, v] of Object.entries(h as Record<string, string>)) headers[k.toLowerCase()] = v;
      }
      site.requests.push({ url: url.href, method: init?.method ?? 'GET', headers });
      if (init?.signal?.aborted) throw new Error('aborted');
      const o = site.override?.(url);
      if (o) return mockResponse(url.href, o);
      return mockResponse(url.href, route(site, url, headers));
    }) as typeof fetch,
  };
  return site;
}

function route(site: MockSite, url: URL, headers: Record<string, string>): MockResponseInit {
  const html = (body: string): MockResponseInit => ({ headers: { 'content-type': 'text/html' }, body });
  const json = (v: unknown): MockResponseInit => ({ headers: { 'content-type': 'application/json' }, body: JSON.stringify(v) });
  const notFound: MockResponseInit = { status: 404, body: 'not found' };

  if (url.origin === REPO) {
    if (url.pathname === '/index.json') return json({ formatVersion: 1, name: 'Example Repo', plugins: site.repoPlugins });
    const b = site.bundles.get(url.pathname.slice(1));
    return b === undefined ? notFound : { headers: { 'content-type': 'text/javascript' }, body: b };
  }
  if (url.origin !== SITE) return notFound;

  const page = Number(url.searchParams.get('page') ?? '1');
  const p = url.pathname;
  if (p === '/popular') return html(grid(SERIES, page));
  if (p === '/latest') return html(grid([...SERIES].reverse(), page));
  if (p === '/search') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const status = url.searchParams.get('status');
    const include = url.searchParams.getAll('genre');
    const exclude = url.searchParams.getAll('exclude');
    let list = SERIES.filter((s) => s.title.toLowerCase().includes(q));
    if (status) list = list.filter((s) => s.status.toLowerCase() === status);
    list = list.filter((s) => include.every((g) => s.genres.includes(g)) && !exclude.some((g) => s.genres.includes(g)));
    if (url.searchParams.get('sort') === 'title') list.sort((a, b) => a.title.localeCompare(b.title));
    if (url.searchParams.get('order') === 'desc' && url.searchParams.get('sort') === 'title') list.reverse();
    return html(grid(list, page));
  }
  let m = /^\/series\/([\w-]+)$/.exec(p);
  if (m) {
    const s = SERIES.find((x) => x.slug === m![1]);
    if (!s) return notFound;
    return html(
      `<h1>${s.title}</h1><span class="author">Author ${s.slug}</span><span class="artist">Artist ${s.slug}</span>` +
        `<span class="status">${s.status}</span><div class="genres">${s.genres.map((g) => `<a>${g}</a>`).join('')}</div>` +
        `<p class="synopsis">About ${s.title}.</p><img class="cover" src="/covers/${s.slug}.jpg">`,
    );
  }
  m = /^\/api\/series\/([\w-]+)\/chapters$/.exec(p);
  if (m) {
    const s = SERIES.find((x) => x.slug === m![1]);
    return s ? json(s.chapters) : notFound;
  }
  m = /^\/read\/(\w+)$/.exec(p);
  if (m) {
    const id = m[1]!;
    const pages = Array.from({ length: 18 }, (_, i) =>
      i % 5 === 4 ? { u: `/img/${id}/${i + 1}.png?o=15,14,13,12,11,10,9,8,7,6,5,4,3,2,1,0`, t: 'tiles' } : { u: `/img/${id}/${i + 1}.png` },
    );
    return html(`<script id="pages" type="application/json">${JSON.stringify({ pages })}</script>`);
  }
  if (p.startsWith('/img/') || p.startsWith('/covers/')) {
    if (p.startsWith('/img/') && headers['referer'] !== `${SITE}/`) return { status: 403, body: 'hotlink' };
    return { headers: { 'content-type': 'image/png' }, body: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) };
  }
  return notFound;
}

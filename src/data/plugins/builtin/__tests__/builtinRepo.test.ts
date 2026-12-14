/**
 * @jest-environment node
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { initDatabase } from '../../../db/openDatabase';
import { openNodeDriver } from '../../../db/testing/nodeDriver';
import { MemoryBundleStore } from '../../BundleStore';
import { HttpClient } from '../../host/http';
import { PluginHost } from '../../PluginHost';
import { PluginManager } from '../../PluginManager';
import { MemorySecretStore } from '../../secrets';
import { mockResponse, sha256Hex } from '../../testing/mockSite';
import { BUILTIN_REPO_URL, withBuiltinRepo } from '../builtinRepo';
import { BUILTIN_FILES } from '../catalog.generated';

jest.setTimeout(30_000);

const ID = 'dev.rnyomi.nhentai';
const SOURCE = { id: `${ID}/all`, name: 'nhentai', lang: 'multi', baseUrl: 'https://nhentai.net', supportsLatest: true, pluginId: ID, nsfw: true };

// Shapes from nhentai's API v2 (https://nhentai.net/api/v2/docs).
const gallery = {
  id: 177013,
  media_id: '987560',
  title: { english: '[Artist] Some Title [English]', japanese: 'ある題名', pretty: 'Some Title' },
  cover: { path: 'galleries/987560/cover.webp' },
  thumbnail: { path: 'galleries/987560/thumb.webp' },
  pages: [{ path: 'galleries/987560/1.jpg' }, { path: '/galleries/987560/2.png' }, { path: 'galleries/987560/3.webp' }],
  scanlator: '',
  upload_date: 1476793729,
  tags: [
    { type: 'artist', name: 'someone' },
    { type: 'group', name: 'a circle' },
    { type: 'tag', name: 'full color' },
    { type: 'language', name: 'english' },
    { type: 'category', name: 'doujinshi' },
  ],
  num_pages: 3,
  num_favorites: 12,
};

const item = (id: number, english_title: string) => ({ id, media_id: String(id * 2), english_title, thumbnail: `galleries/${id * 2}/thumb.jpg` });
const page = (numPages: number) => ({ result: [item(177013, 'Some Title'), item(228922, 'Other')], num_pages: numPages, per_page: 25 });

const hosts: PluginHost[] = [];
afterEach(() => hosts.splice(0).forEach((h) => h.disposeAll()));

function setup(opts: { cdn?: unknown; limited?: number; apiKey?: string } = {}) {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  let limited = opts.limited ?? 0;
  const site = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    requests.push({ url: url.href, headers: { ...(init?.headers as Record<string, string>) } });
    const json = (v: unknown, status = 200) => mockResponse(url.href, { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(v) });
    if (url.host !== 'nhentai.net') return mockResponse(url.href, { status: 404 });
    if (limited > 0 && url.pathname.startsWith('/api/v2/galleries/')) {
      limited--;
      return mockResponse(url.href, { status: 429, headers: { 'retry-after': '0' }, body: '{"detail":"Too many requests"}' });
    }
    if (url.pathname === '/api/v2/cdn') return opts.cdn === undefined ? mockResponse(url.href, { status: 404, body: 'nope' }) : json(opts.cdn);
    if (url.pathname === '/api/v2/galleries/177013') return json(gallery);
    if (url.pathname === '/api/v2/galleries/1') return json({ detail: 'Not found' }, 404);
    if (url.pathname === '/api/v2/search') return json(page(3));
    if (url.pathname === '/api/v2/galleries') return json(page(1));
    if (url.pathname === '/api/v1/old') return mockResponse(url.href, { body: '<html>moved</html>' });
    return mockResponse(url.href, { status: 404 });
  }) as typeof fetch;
  const db = initDatabase(openNodeDriver());
  const bundles = new MemoryBundleStore();
  const http = new HttpClient({ fetch: site, allowPrivateNetwork: false, userAgent: () => 'rnyomi-test' });
  const host = new PluginHost({ db, http, bundles, hostVersion: '0.1.0', locale: () => 'en', secrets: new MemorySecretStore() });
  hosts.push(host);
  const manager = new PluginManager({
    db, host, bundles, fetch: withBuiltinRepo(site), hostVersion: '0.1.0', allowLocalHttp: false, refreshHours: () => 24,
  });
  const install = async () => {
    await manager.addRepo(BUILTIN_REPO_URL);
    await manager.install(ID);
    if (opts.apiKey) host.setPref(SOURCE.id, 'apiKey', opts.apiKey);
    return host.source(SOURCE);
  };
  return { requests, host, manager, install };
}

describe('built-in repo', () => {
  it('is generated from plugins/ and up to date', () => {
    expect(() =>
      execFileSync(process.execPath, [join(__dirname, '../../../../../tools/build-builtin-plugins.mjs'), '--check'], { stdio: 'pipe' }),
    ).not.toThrow();
    const index = JSON.parse(BUILTIN_FILES['index.json']!) as { plugins: { bundleUrl: string; sha256: string }[] };
    for (const p of index.plugins) expect(sha256Hex(BUILTIN_FILES[p.bundleUrl]!)).toBe(p.sha256);
  });

  it('serves its files without the network and 404s anything else', async () => {
    const inner = jest.fn();
    const f = withBuiltinRepo(inner as unknown as typeof fetch);
    const res = await f(BUILTIN_REPO_URL);
    expect(res.status).toBe(200);
    expect(Number(res.headers.get('content-length'))).toBe(new Uint8Array(await res.arrayBuffer()).length);
    expect((await f('https://plugins.rnyomi.invalid/nope.js')).status).toBe(404);
    expect(inner).not.toHaveBeenCalled();
  });
});

describe('nhentai plugin', () => {
  it('installs from the built-in repo and browses, opens and reads a gallery through API v2', async () => {
    const { manager, requests, install } = setup();
    const src = await install();
    expect(manager.getCatalog().rows).toEqual([
      expect.objectContaining({ kind: 'installed', plugin: expect.objectContaining({ id: ID, version: '1.1.0', nsfw: true }) }),
    ]);
    expect(requests).toEqual([]); // the repo never touches the network

    const popular = await src.getPopular(1);
    expect(popular.hasNextPage).toBe(true);
    expect(popular.items).toEqual([
      { url: '/g/177013/', title: 'Some Title', coverUrl: 'https://t.nhentai.net/galleries/354026/thumb.jpg' },
      expect.objectContaining({ url: '/g/228922/', title: 'Other' }),
    ]);
    const pop = new URL(requests.filter((r) => r.url.includes('/api/v2/search')).at(-1)!.url);
    expect(pop.pathname).toBe('/api/v2/search');
    expect(pop.searchParams.get('query')).toBe('pages:>0');
    expect(pop.searchParams.get('sort')).toBe('popular-week');

    const latest = await src.getLatest(1);
    expect(new URL(requests.at(-1)!.url).pathname).toBe('/api/v2/galleries');
    expect(latest.items.map((i) => i.url)).toEqual(['/g/177013/', '/g/228922/']);
    expect(latest.hasNextPage).toBe(false);

    await src.search('maid', 2, [
      { key: 'sort', value: 'date' },
      { key: 'language', value: 'english' },
      { key: 'tags', value: 'full color, -yaoi' },
    ] as never);
    const q = new URL(requests.at(-1)!.url);
    expect(q.searchParams.get('query')).toBe('maid tag:"full color" -tag:"yaoi" language:"english"');
    expect(q.searchParams.get('sort')).toBe('date');
    expect(q.searchParams.get('page')).toBe('2');

    const byNumber = await src.search('177013', 1, []);
    expect(byNumber.items).toEqual([
      { url: '/g/177013/', title: '[Artist] Some Title [English]', coverUrl: 'https://t.nhentai.net/galleries/987560/thumb.webp' },
    ]);

    const details = await src.getMangaDetails({ url: '/g/177013/' } as never);
    expect(details).toMatchObject({
      title: '[Artist] Some Title [English]',
      artist: 'someone',
      author: 'a circle',
      genres: ['full color'],
      status: 'completed',
      coverUrl: 'https://t.nhentai.net/galleries/987560/cover.webp',
    });
    expect(details.description).toContain('3 pages');

    const chapters = await src.getChapters({ url: '/g/177013/' } as never);
    expect(chapters).toEqual([expect.objectContaining({ url: '/g/177013/', uploadDate: 1476793729000 })]);

    const pages = await src.getPages(chapters[0]! as never);
    expect(pages.map((p) => p.imageUrl)).toEqual([
      'https://i.nhentai.net/galleries/987560/1.jpg',
      'https://i.nhentai.net/galleries/987560/2.png',
      'https://i.nhentai.net/galleries/987560/3.webp',
    ]);
    // Details, chapters and pages share one gallery request (the API allows 20 a minute).
    expect(requests.filter((r) => r.url.includes('/api/v2/galleries/177013'))).toHaveLength(1);
    expect(requests.every((r) => !('Authorization' in r.headers))).toBe(true);
  });

  it('uses the CDN config, sends the API key to the API only, and waits out 429s', async () => {
    const { requests, install } = setup({
      cdn: { image_servers: ['https://i3.nhentai.net', 'https://i5.nhentai.net'], thumb_servers: ['https://t2.nhentai.net'] },
      limited: 2,
      apiKey: 'secret-key',
    });
    const src = await install();
    const pages = await src.getPages({ url: '/g/177013/' } as never);
    expect(pages[0]!.imageUrl).toBe('https://i3.nhentai.net/galleries/987560/1.jpg');
    const details = await src.getMangaDetails({ url: '/g/177013/' } as never);
    expect(details.coverUrl).toBe('https://t2.nhentai.net/galleries/987560/cover.webp');
    expect(requests.filter((r) => r.url.includes('/galleries/177013'))).toHaveLength(3); // two 429s, then the gallery
    for (const r of requests) expect(r.headers.Authorization).toBe('Key secret-key');
    const req = await src.getImageRequest?.(pages[0]! as never);
    expect(JSON.stringify(req ?? {})).not.toContain('secret-key');
  });

  it('reports a missing gallery as not found', async () => {
    const { install } = setup();
    const src = await install();
    await expect(src.getMangaDetails({ url: '/g/1/' } as never)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

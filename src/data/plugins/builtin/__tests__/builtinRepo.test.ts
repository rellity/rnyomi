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

const gallery = {
  id: 177013,
  media_id: '987560',
  title: { english: '[Artist] Some Title [English]', japanese: 'ある題名', pretty: 'Some Title' },
  images: { pages: [{ t: 'j' }, { t: 'p' }, { t: 'w' }], cover: { t: 'j' }, thumbnail: { t: 'j' } },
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

// The site writes the gallery as JSON.parse("…") with quotes escaped as \u0022.
const galleryPage = `<html><body><div id="thumbnail-container"><img data-src="https://t3.nhentai.net/galleries/987560/1t.jpg"></div>
<script>window._gallery = JSON.parse(${JSON.stringify(JSON.stringify(gallery)).replace(/\\"/g, '\\u0022')});</script></body></html>`;

const card = (id: number, title: string) =>
  `<div class="gallery"><a href="/g/${id}/" class="cover"><img class="lazyload" data-src="https://t3.nhentai.net/galleries/${id}/thumb.jpg" src="data:image/gif;base64,R0lGOD"><div class="caption">${title}</div></a></div>`;
const listing = (next: boolean, popular = false) => `<html><body>
${popular ? `<div class="container index-container index-popular">${card(1, 'Popular now')}</div>` : ''}
<div class="container index-container">${card(177013, 'Some Title')}${card(228922, 'Other')}</div>
<section class="pagination">${next ? '<a href="?page=2" class="next">next</a>' : ''}</section></body></html>`;

function setup() {
  const requests: string[] = [];
  const site = (async (input: string | URL | Request) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    requests.push(url.href);
    if (url.host !== 'nhentai.net') return mockResponse(url.href, { status: 404 });
    if (url.pathname === '/g/177013/') return mockResponse(url.href, { body: galleryPage });
    if (url.pathname === '/search/') return mockResponse(url.href, { body: listing(true) });
    if (url.pathname === '/') return mockResponse(url.href, { body: listing(false, true) });
    return mockResponse(url.href, { status: 404 });
  }) as typeof fetch;
  const db = initDatabase(openNodeDriver());
  const bundles = new MemoryBundleStore();
  const http = new HttpClient({ fetch: site, allowPrivateNetwork: false, userAgent: () => 'rnyomi-test' });
  const host = new PluginHost({ db, http, bundles, hostVersion: '0.1.0', locale: () => 'en', secrets: new MemorySecretStore() });
  const manager = new PluginManager({
    db, host, bundles, fetch: withBuiltinRepo(site), hostVersion: '0.1.0', allowLocalHttp: false, refreshHours: () => 24,
  });
  return { requests, host, manager };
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
  it('installs from the built-in repo and browses, opens and reads a gallery', async () => {
    const { manager, host, requests } = setup();
    await manager.addRepo(BUILTIN_REPO_URL);
    expect(manager.getCatalog().rows).toEqual([
      expect.objectContaining({ kind: 'available', listing: expect.objectContaining({ id: ID, nsfw: true }) }),
    ]);
    await manager.install(ID);
    expect(requests).toEqual([]); // the repo never touches the network

    const src = host.source(SOURCE);
    const popular = await src.getPopular(1);
    expect(popular.hasNextPage).toBe(true);
    expect(popular.items).toEqual([
      { url: '/g/177013/', title: 'Some Title', coverUrl: 'https://t3.nhentai.net/galleries/177013/thumb.jpg' },
      expect.objectContaining({ url: '/g/228922/' }),
    ]);
    expect(requests.at(-1)).toContain('sort=popular-week');

    const latest = await src.getLatest(1);
    expect(latest.items.map((i) => i.url)).toEqual(['/g/177013/', '/g/228922/']); // "popular now" row skipped
    expect(latest.hasNextPage).toBe(false);

    await src.search('maid', 2, [
      { key: 'sort', value: 'date' },
      { key: 'language', value: 'english' },
      { key: 'tags', value: 'full color, -yaoi' },
    ] as never);
    const q = new URL(requests.at(-1)!);
    expect(q.searchParams.get('q')).toBe('maid tag:"full color" -tag:"yaoi" language:english');
    expect(q.searchParams.get('sort')).toBe('date');
    expect(q.searchParams.get('page')).toBe('2');

    const byNumber = await src.search('177013', 1, []);
    expect(byNumber.items).toEqual([
      { url: '/g/177013/', title: '[Artist] Some Title [English]', coverUrl: 'https://t3.nhentai.net/galleries/987560/thumb.jpg' },
    ]);

    const details = await src.getMangaDetails({ url: '/g/177013/' } as never);
    expect(details).toMatchObject({
      title: '[Artist] Some Title [English]',
      artist: 'someone',
      author: 'a circle',
      genres: ['full color'],
      status: 'completed',
      coverUrl: 'https://t3.nhentai.net/galleries/987560/cover.jpg',
    });
    expect(details.description).toContain('3 pages');

    const chapters = await src.getChapters({ url: '/g/177013/' } as never);
    expect(chapters).toEqual([expect.objectContaining({ url: '/g/177013/', uploadDate: 1476793729000 })]);

    const pages = await src.getPages(chapters[0]! as never);
    expect(pages.map((p) => p.imageUrl)).toEqual([
      'https://i3.nhentai.net/galleries/987560/1.jpg',
      'https://i3.nhentai.net/galleries/987560/2.png',
      'https://i3.nhentai.net/galleries/987560/3.webp',
    ]);
    host.disposeAll();
  });
});

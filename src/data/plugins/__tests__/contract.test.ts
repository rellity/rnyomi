/**
 * @jest-environment node
 *
 * Runs the reference plugin (docs/spec/appendix/sample-plugin.md) against the
 * mock site through every Source method, plus host fallbacks for minimal plugins.
 */
import { validateChapters, validatePagedResult } from '../../../domain/sources/validate';
import type { FilterValue, SourceInfo } from '../../../domain/sources/types';
import { initDatabase } from '../../db/openDatabase';
import { openNodeDriver } from '../../db/testing/nodeDriver';
import { MemoryBundleStore } from '../BundleStore';
import { HttpClient } from '../host/http';
import { PluginHost } from '../PluginHost';
import { createMockSite, exampleBundle, PLUGIN_ID, SITE, SOURCE_ID } from '../testing/mockSite';

jest.setTimeout(30_000);

async function hostWith(pluginId: string, bundle: string, sourceKeys = ['en']) {
  const db = initDatabase(openNodeDriver());
  const site = createMockSite();
  const bundles = new MemoryBundleStore();
  await bundles.write(`${pluginId}/1.0.0/bundle.js`, bundle);
  db.run(
    `INSERT INTO plugin (id, repoId, name, version, apiVersion, lang, nsfw, sha256, bundlePath, enabled, installedAt, status)
     VALUES (?, NULL, 'P', '1.0.0', '1.0.0', 'en', 0, ?, ?, 1, 0, 'ok')`,
    [pluginId, 'd'.repeat(64), `${pluginId}/1.0.0/bundle.js`],
  );
  for (const k of sourceKeys) {
    db.run('INSERT INTO source (id, pluginId, name, lang, baseUrl, supportsLatest) VALUES (?, ?, ?, ?, ?, 1)', [`${pluginId}/${k}`, pluginId, 'S', 'en', SITE]);
  }
  const http = new HttpClient({ fetch: site.fetch, allowPrivateNetwork: false, userAgent: () => 'rnyomi-test' });
  const host = new PluginHost({ db, http, bundles, hostVersion: '0.1.0', locale: () => 'en' });
  const info = (key = 'en'): SourceInfo => ({
    id: `${pluginId}/${key}`, name: 'S', lang: 'en', baseUrl: SITE, supportsLatest: true, pluginId, nsfw: false,
  });
  return { db, site, host, info };
}

describe('reference plugin contract', () => {
  let ctx: Awaited<ReturnType<typeof hostWith>>;
  beforeAll(async () => {
    ctx = await hostWith(PLUGIN_ID, exampleBundle());
  });
  afterAll(() => ctx.host.disposeAll());

  it('popular and latest page through the catalogue', async () => {
    const src = ctx.host.source(ctx.info());
    const p1 = await src.getPopular(1);
    const p2 = await src.getPopular(2);
    expect(p1.items[0]!.title).toBe('Series 1');
    expect(p2.items[0]!.title).toBe('Series 13');
    const latest = await src.getLatest(1);
    expect(latest.items[0]!.title).toBe('Series 30');
  });

  it('@req PLG-12 search receives every keyed filter value', async () => {
    const src = ctx.host.source(ctx.info());
    const filters = await src.getFilters();
    expect(filters.map((f) => f.type)).toEqual(['header', 'select', 'group', 'separator', 'sort']);
    const values: FilterValue[] = [
      { key: 'status', value: 'completed' },
      { key: 'genre', value: [{ key: 'action', value: 'include' }, { key: 'comedy', value: 'exclude' }, { key: 'drama', value: 'ignore' }] },
      { key: 'sort', value: { value: 'title', ascending: true } },
    ];
    const res = await src.search('series 1', 1, values);
    const req = ctx.site.requests.at(-1)!;
    const u = new URL(req.url);
    expect(u.searchParams.get('status')).toBe('completed');
    expect(u.searchParams.getAll('genre')).toEqual(['action']);
    expect(u.searchParams.getAll('exclude')).toEqual(['comedy']);
    expect(u.searchParams.get('sort')).toBe('title');
    expect(res.items.map((i) => i.title)).toEqual(['Series 1', 'Series 13', 'Series 19']);
  });

  it('details, chapters and pages', async () => {
    const src = ctx.host.source(ctx.info());
    const details = await src.getMangaDetails({ url: '/series/series-4' });
    expect(details).toEqual({
      title: 'Series 4', author: 'Author series-4', artist: 'Artist series-4', description: 'About Series 4.',
      genres: ['comedy'], status: 'completed', coverUrl: `${SITE}/covers/series-4.jpg`,
    });
    const chapters = await src.getChapters({ url: '/series/series-4' });
    expect(chapters.map((c) => c.url)).toEqual(['/read/s4c3', '/read/s4c2', '/read/s4c1']);
    expect(chapters[0]).toMatchObject({ name: 'Chapter 3', number: 3, volume: 1, scanlator: 'Team A', uploadDate: Date.parse('2026-03-01T00:00:00Z') });

    const pages = await src.getPages({ url: '/read/s4c3' });
    expect(pages).toHaveLength(18);
    expect(pages.filter((p) => p.transform?.type === 'tiles')).toHaveLength(3);
    const resolved = await src.resolvePage(pages[4]!);
    expect(resolved.transform).toEqual({ type: 'tiles', cols: 4, rows: 4, order: [15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0] });
    const req = await src.getImageRequest(resolved);
    expect(req.headers?.Referer).toBe(`${SITE}/`);
  });

  it('source headers from getHeaders() are sent with plugin requests', async () => {
    await ctx.host.source(ctx.info()).getPopular(1);
    expect(ctx.site.requests.at(-1)!.headers['referer']).toBe(`${SITE}/`);
    expect(ctx.site.requests.at(-1)!.headers['user-agent']).toBe('rnyomi-test');
  });

  it('resolveUrl and getWebUrl', async () => {
    const src = ctx.host.source(ctx.info());
    expect(await src.resolveUrl(`${SITE}/series/series-2`)).toEqual({ type: 'manga', manga: { url: '/series/series-2' } });
    expect(await src.resolveUrl('https://elsewhere.test/series/x')).toBeNull();
    expect(await src.getWebUrl({ url: '/series/series-2' })).toBe(`${SITE}/series/series-2`);
  });

  it('a 404 from the site surfaces as NOT_FOUND', async () => {
    await expect(ctx.host.source(ctx.info()).getMangaDetails({ url: '/series/nope' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('@req PLG-26 optional methods and feature detection', () => {
  const minimal = `
    globalThis.plugin = {
      meta: () => ({ id: "test.minimal", version: "1.0.0", apiVersion: "1.0.0",
        sources: [{ key: "x", name: "Minimal", lang: "en", baseUrl: "${SITE}", supportsLatest: false }] }),
      createSource: () => ({
        getPopular: async () => ({ items: [], hasNextPage: false }),
        search: async () => ({ items: [], hasNextPage: false }),
        getMangaDetails: async () => ({}),
        getChapters: async () => [],
        getPages: async () => [{ index: 0, imageUrl: "${SITE}/img/a.png", headers: { "X-A": "1" } }],
        // Uses a host API that may not exist in older hosts, guarded by feature detection.
        probe: () => typeof host.someFutureApi === "undefined" && typeof host.http.request === "function",
      }),
    };`;

  it('loads and the host falls back for every optional method', async () => {
    const { host, info } = await hostWith('test.minimal', minimal, ['x']);
    const src = host.source(info('x'));
    expect(await src.getFilters()).toEqual([]);
    expect(await src.getPreferences()).toEqual([]);
    expect(await src.resolveUrl(`${SITE}/x`)).toBeNull();
    expect(await src.getWebUrl({ url: '/x' })).toBeNull();
    const [page] = await src.getPages({ url: '/c' });
    const resolved = await src.resolvePage(page!);
    expect(resolved).toEqual({ imageUrl: `${SITE}/img/a.png`, headers: { 'X-A': '1' } });
    expect(await src.getImageRequest(resolved)).toEqual({ url: `${SITE}/img/a.png`, headers: { 'X-A': '1' } });
    expect(await host.has('test.minimal/x', 'probe')).toBe(true);
    expect(await host.has('test.minimal/x', 'getFilters')).toBe(false);
    expect(await host.call('test.minimal/x', 'probe', [])).toBe(true);
    host.disposeAll();
  });
});

describe('validation of plugin output', () => {
  it('@req PLG-09 drops items missing a title and keeps the rest; a bad shape is PARSE', () => {
    const r = validatePagedResult({ items: [{ url: '/a', title: 'A' }, { url: '/b' }, { url: '/c', title: '  ' }, 'x', { url: '/a', title: 'dup' }], hasNextPage: true });
    expect(r).toEqual({ items: [{ url: '/a', title: 'A' }], hasNextPage: true });
    expect(() => validatePagedResult({ items: 'nope' })).toThrow(expect.objectContaining({ code: 'PARSE' }));
    expect(() => validatePagedResult([])).toThrow(expect.objectContaining({ code: 'PARSE' }));
  });

  it('@req PLG-11 duplicate chapter urls keep the first, in list order', () => {
    const r = validateChapters([
      { url: '/c3', name: 'Three' },
      { url: '/c2', name: 'Two' },
      { url: '/c3', name: 'Three again' },
      { url: '/c1', name: 'One', number: 1, uploadDate: -5 },
    ]);
    expect(r).toEqual([{ url: '/c3', name: 'Three' }, { url: '/c2', name: 'Two' }, { url: '/c1', name: 'One', number: 1 }]);
  });
});

it('the sample plugin id constant matches the fixture', () => {
  expect(SOURCE_ID).toBe(`${PLUGIN_ID}/en`);
});

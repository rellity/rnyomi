/**
 * @jest-environment node
 */
import { SourceError } from '../../../domain/sources/errors';
import { filterValues } from '../../../domain/sources/filters';
import type { SourceInfo } from '../../../domain/sources/types';
import { mapFilters, MihonSource, nativeIdOf, toNativeStates } from '../MihonSource';
import type { NativeFilter } from '../MihonNative';
import { FakeMihonNative } from '../testing/FakeMihonNative';

const info: SourceInfo = { id: 'mihon:p.alpha/9124545289113350724', name: 'Alpha', lang: 'en', baseUrl: 'https://a.test', supportsLatest: true, pluginId: 'mihon:p.alpha', nsfw: false };
const setup = () => {
  const native = new FakeMihonNative();
  return { native, source: new MihonSource(native, info) };
};

describe('@req MHN-03 Mihon source calls', () => {
  it('uses the 64-bit native id and maps catalogue pages', async () => {
    const { native, source } = setup();
    expect(nativeIdOf(info.id)).toBe('9124545289113350724');
    const r = await source.getPopular(1);
    expect(native.calls[0]).toEqual({ fn: 'popular', args: ['9124545289113350724', 1] });
    expect(r).toEqual({ items: [{ url: '/m/1', title: 'One', coverUrl: 'https://c.test/1.jpg' }], hasNextPage: true });
    expect((await source.getLatest(1)).items).toEqual([{ url: '/m/2', title: 'Two' }]);
  });

  it('refuses latest when the source has none', async () => {
    const native = new FakeMihonNative();
    const s = new MihonSource(native, { ...info, supportsLatest: false });
    await expect(s.getLatest(1)).rejects.toMatchObject({ code: 'UNSUPPORTED' });
  });

  it('maps details and chapters', async () => {
    const { source } = setup();
    expect(await source.getMangaDetails({ url: '/m/1' })).toEqual({ title: 'One', author: 'A', description: 'D', genres: ['x', 'y'], status: 'hiatus', coverUrl: 'https://c.test/1.jpg' });
    expect(await source.getChapters({ url: '/m/1' })).toEqual([
      { url: '/c/2', name: 'Ch 2', number: 2, scanlator: 'G', uploadDate: 1700000000000 },
      { url: '/c/1', name: 'Ch 1' },
    ]);
  });

  it('turns native error codes into SourceErrors', async () => {
    const { native, source } = setup();
    native.error = { code: 'HTTP', message: 'HTTP 403' };
    await expect(source.getPopular(1)).rejects.toEqual(new SourceError('HTTP', 'HTTP 403'));
    native.error = { code: 'weird', message: 'boom' };
    await expect(source.getPopular(1)).rejects.toMatchObject({ code: 'PLUGIN_ERROR' });
  });

  it('honours an aborted signal', async () => {
    const { source } = setup();
    const c = new AbortController();
    c.abort();
    await expect(source.getPopular(1, { signal: c.signal })).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  it('gives the web URL', async () => {
    expect(await setup().source.getWebUrl({ url: '/m/1' })).toBe('https://site.test/m/1');
  });
});

describe('@req MHN-05 images through the native client', () => {
  // lib 1.6 extensions (MangaDex) read Page.index and throw on a page made without one,
  // so every native page image call carries the page's index.
  it('resolves pages to cached files and requests them as file URIs', async () => {
    const { native, source } = setup();
    const pages = await source.getPages({ url: '/c/1' });
    expect(pages.map((p) => p.index)).toEqual([0, 1]);
    expect(pages.every((p) => p.imageUrl === undefined)).toBe(true);
    const r0 = await source.resolvePage(pages[0]!);
    expect(native.calls.at(-1)).toEqual({ fn: 'image', args: ['9124545289113350724', '/p/1', 'https://i.test/1.jpg', 0] });
    expect(r0.imageUrl.startsWith('file:///')).toBe(true);
    await source.resolvePage(pages[1]!);
    expect(native.calls.at(-1)!.args).toEqual(['9124545289113350724', '/p/2', null, 1]);
    expect(await source.getImageRequest(r0)).toEqual({ url: r0.imageUrl });
  });

  it('reports download progress of a page and unsubscribes after', async () => {
    const { native, source } = setup();
    const pages = await source.getPages({ url: '/c/1' });
    const seen: number[] = [];
    await source.resolvePage(pages[0]!, { onProgress: (f) => seen.push(f) });
    expect(seen).toEqual([0.25, 1]);
    expect(native.progressSubscribers).toBe(0);
    await source.resolvePage(pages[1]!);
    expect(native.calls.at(-1)!.args).toEqual(['9124545289113350724', '/p/2', null, 1]);
  });

  it('fetches covers natively too', async () => {
    const { native, source } = setup();
    const req = await source.getImageRequest({ imageUrl: 'https://c.test/1.jpg' });
    // Not through image(): MangaDex's imageRequest parses page.url and fails on covers.
    expect(native.calls.at(-1)).toEqual({ fn: 'cover', args: ['9124545289113350724', 'https://c.test/1.jpg'] });
    expect(req.url.startsWith('file:///')).toBe(true);
  });
});

describe('@req MHN-04 filters', () => {
  const nativeFilters: NativeFilter[] = [
    { type: 'header', name: 'Note' },
    { type: 'separator' },
    { type: 'text', path: '2', name: 'Author', state: '' },
    { type: 'select', path: '3', name: 'Type', values: ['All', 'Manga', 'Manhwa'], state: 1 },
    { type: 'sort', path: '4', name: 'Sort', values: ['Latest', 'Popular'], state: { index: 1, ascending: false } },
    { type: 'group', path: '5', name: 'Genres', children: [
      { type: 'tristate', path: '5.0', name: 'Action', state: 0 },
      { type: 'checkbox', path: '5.1', name: 'Comedy', state: true },
    ] },
    { type: 'group', path: '6', name: 'Mixed', children: [{ type: 'select', path: '6.0', name: 'Year', values: ['Any', '2024'], state: 0 }] },
    { type: 'sort', path: '7', name: 'Unset', values: ['A'], state: null },
  ];

  it('maps Mihon filters to rnyomi filters, flattening mixed groups', () => {
    const types = new Map();
    const f = mapFilters(nativeFilters, types);
    expect(f).toEqual([
      { type: 'header', name: 'Note' },
      { type: 'separator' },
      { type: 'text', key: '2', name: 'Author' },
      { type: 'select', key: '3', name: 'Type', options: [{ value: '0', label: 'All' }, { value: '1', label: 'Manga' }, { value: '2', label: 'Manhwa' }], default: '1' },
      { type: 'sort', key: '4', name: 'Sort', options: [{ value: '0', label: 'Latest' }, { value: '1', label: 'Popular' }], default: { value: '1', ascending: false } },
      { type: 'group', key: '5', name: 'Genres', children: [
        { type: 'tristate', key: '5.0', name: 'Action', default: 'ignore' },
        { type: 'checkbox', key: '5.1', name: 'Comedy', default: true },
      ] },
      { type: 'header', name: 'Mixed' },
      { type: 'select', key: '6.0', name: 'Year', options: [{ value: '0', label: 'Any' }, { value: '1', label: '2024' }], default: '0' },
      { type: 'sort', key: '7', name: 'Unset', options: [{ value: '0', label: 'A' }] },
    ]);
  });

  it('round-trips values to native states by path', async () => {
    const { native, source } = setup();
    native.filterList = nativeFilters;
    const filters = await source.getFilters();
    const values = filterValues(filters, {
      '2': 'Oda',
      '3': '2',
      '5': [{ key: '5.0', value: 'exclude' }, { key: '5.1', value: false }],
      '6.0': '1',
    });
    await source.search('q', 1, values);
    expect(native.calls.at(-1)).toEqual({
      fn: 'search',
      args: ['9124545289113350724', 'q', 1, [
        { path: '2', value: 'Oda' },
        { path: '3', value: 2 },
        { path: '4', value: { index: 1, ascending: false } },
        { path: '5.0', value: 2 },
        { path: '5.1', value: false },
        { path: '6.0', value: 1 },
        { path: '7', value: { index: 0, ascending: true } },
      ]],
    });
    expect(native.calls.filter((c) => c.fn === 'filters')).toHaveLength(1); // cached
  });

  it('loads filter types before a search that has values', async () => {
    const { native, source } = setup();
    native.filterList = nativeFilters;
    await source.search('', 1, [{ key: '3', value: '1' }]);
    expect(native.calls.map((c) => c.fn)).toEqual(['filters', 'search']);
    expect(toNativeStates([{ key: 'nope', value: 'x' }], new Map())).toEqual([]);
  });
});

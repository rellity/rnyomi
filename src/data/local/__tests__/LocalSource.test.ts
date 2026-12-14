/**
 * @jest-environment node
 */
import { zipSync } from 'fflate';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { writeComicInfo } from '../../../domain/downloads/comicInfo';
import { zipStored } from '../../../domain/files/zip';
import { LocalSource } from '../../../domain/local/LocalSource';
import { ChapterLoader } from '../../../domain/reader/pages';
import { FakeSourceGateway } from '../../../domain/sources/testing/FakeSource';
import type { Chapter, Series } from '../../../domain/library/types';
import { NodeFileSystem } from '../../files/testing/nodeFileSystem';

const PNG = (n: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]);
const enc = new TextEncoder();

async function tree() {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'rnyomi-local-'));
  const local = path.join(root, 'local');
  const a = path.join(local, 'Series A');
  await fsp.mkdir(path.join(a, 'Chapter 02', 'nested'), { recursive: true });
  await fsp.writeFile(path.join(a, 'cover.jpg'), PNG(0));
  await fsp.writeFile(path.join(a, 'details.json'), JSON.stringify({ title: 'Alpha Saga', author: 'Writer W', status: 'completed', genres: ['Drama'] }));
  await fsp.writeFile(path.join(a, 'ComicInfo.xml'), writeComicInfo({ series: 'Ignored Title', summary: 'From ComicInfo' }));
  await fsp.writeFile(
    path.join(a, 'Chapter 01.cbz'),
    zipStored([
      { name: 'ComicInfo.xml', data: enc.encode(writeComicInfo({ number: '1.5', title: 'Opening' })) },
      { name: '10.png', data: PNG(10) },
      { name: '2.png', data: PNG(2) },
      { name: '__MACOSX/._2.png', data: PNG(99) },
    ]),
  );
  await fsp.writeFile(path.join(a, 'Chapter 02', '10.png'), PNG(10));
  await fsp.writeFile(path.join(a, 'Chapter 02', '2.png'), PNG(2));
  await fsp.writeFile(path.join(a, 'Chapter 02', '.hidden.png'), PNG(9));
  await fsp.writeFile(path.join(a, 'Chapter 02', 'nested', '1.png'), PNG(1));
  await fsp.writeFile(path.join(a, 'Vol 1 Ch 3.zip'), zipSync({ 'p/1.jpg': new Uint8Array([0xff, 0xd8, 0xff, 1]) }));
  await fsp.writeFile(path.join(a, 'Extra.pdf'), 'x');
  await fsp.mkdir(path.join(a, 'empty folder'));
  await fsp.mkdir(path.join(local, 'Beta'), { recursive: true });
  const fs = new NodeFileSystem();
  const src = new LocalSource(fs, () => [local]);
  return { root, local, src, fs };
}

describe('@req LOC-01 chapters are direct children', () => {
  it('archives and image folders count; unsupported formats are reported', async () => {
    const { src, local } = await tree();
    const ch = await src.getChapters({ url: '0:Series A' });
    expect(ch.map((c) => c.url)).toEqual(['0:Series A/Vol 1 Ch 3.zip', '0:Series A/Chapter 02', '0:Series A/Chapter 01.cbz']);
    expect(src.lastReport.unsupported).toEqual([path.join(local, 'Series A', 'Extra.pdf')]);
  });
});

describe('@req LOC-02 natural sort, hidden ignored', () => {
  it('orders 2 before 10 and skips hidden and nested files', async () => {
    const { src } = await tree();
    const folder = await src.storedPages('0:Series A/Chapter 02');
    expect(folder.map((p) => path.basename(p.key))).toEqual(['2.png', '10.png']);
    const cbz = await src.storedPages('0:Series A/Chapter 01.cbz');
    expect(cbz.map((p) => p.key.split('#')[1])).toEqual(['2.png', '10.png']);
  });
});

describe('@req LOC-03 metadata and numbers', () => {
  it('details.json wins over ComicInfo; numbers from ComicInfo then name', async () => {
    const { src } = await tree();
    const d = await src.getMangaDetails({ url: '0:Series A' });
    expect(d).toMatchObject({ title: 'Alpha Saga', author: 'Writer W', status: 'completed', genres: ['Drama'], description: 'From ComicInfo' });
    expect(d.coverUrl).toMatch(/cover\.jpg$/);
    const ch = await src.getChapters({ url: '0:Series A' });
    expect(ch.map((c) => [c.name, c.number])).toEqual([
      ['Vol 1 Ch 3', 3],
      ['Chapter 02', 2],
      ['Opening', 1.5],
    ]);
    const pop = await src.getPopular(1);
    expect(pop.items.map((i) => i.title)).toEqual(['Beta', 'Alpha Saga']); // sorted by directory name
    expect((await src.search('bet', 1, [])).items.map((i) => i.url)).toEqual(['0:Beta']);
  });

  it('rejects path traversal', async () => {
    const { src } = await tree();
    await expect(src.getChapters({ url: '0:..' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(src.storedPages('0:Series A/../x')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('@req LOC-05 archive pages by entry, no extraction', () => {
  it('reader pages load as data URIs from the archive; deflated entries work', async () => {
    const { src, root } = await tree();
    const loader = new ChapterLoader({ sources: new FakeSourceGateway(), images: { load: async () => ({ uri: '' }) }, localSource: src });
    const series = { id: 1, sourceId: 'local', url: '0:Series A' } as Series;
    const pages = await loader.pages(series, { id: 1, url: '0:Series A/Chapter 01.cbz', downloaded: false } as Chapter);
    expect(pages.map((p) => p.kind)).toEqual(['local', 'local']);
    expect((await loader.image('local', pages[0]!)).uri).toMatch(/^data:image\/png;base64,/);
    const zipPages = await loader.pages(series, { id: 2, url: '0:Series A/Vol 1 Ch 3.zip', downloaded: false } as Chapter);
    expect((await loader.image('local', zipPages[0]!)).uri).toMatch(/^data:image\/jpeg;base64,/);
    const listing = await fsp.readdir(path.join(root, 'local', 'Series A'));
    expect(listing.some((n) => n.endsWith('_tmp') || n === 'p')).toBe(false);
  });
});

describe('@req ARC-02 the local source goes through the gateway', () => {
  it('get("local") returns it with the same Source interface; it is unavailable until registered', async () => {
    const { SourceGatewayImpl } = await import('../../sources/SourceGatewayImpl');
    const { initDatabase } = await import('../../db/openDatabase');
    const { openNodeDriver } = await import('../../db/testing/nodeDriver');
    const db = initDatabase(openNodeDriver());
    const gw = new SourceGatewayImpl(db, {} as never, () => () => {});
    expect(gw.info('local')).toMatchObject({ name: 'Local files', available: false });
    const { src } = await tree();
    gw.setLocalSource(src);
    expect(gw.info('local')!.available).toBe(true);
    const viaGateway = gw.get('local');
    expect(viaGateway).toBe(src);
    expect((await viaGateway.getPopular(1)).items.length).toBe(2);
  });
});

/**
 * @jest-environment node
 */
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { aheadToQueue, newChaptersToQueue } from '../../../domain/downloads/automation';
import { SeriesService } from '../../../domain/library/SeriesService';
import { FakeSource, FakeSourceGateway } from '../../../domain/sources/testing/FakeSource';
import { initDatabase } from '../../db/openDatabase';
import { openNodeDriver } from '../../db/testing/nodeDriver';
import { NodeFileSystem } from '../../files/testing/nodeFileSystem';
import { CoverStore } from '../CoverStore';
import { LibraryStore } from '../LibraryStore';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function setup(online = true) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'rnyomi-cov-'));
  const db = initDatabase(openNodeDriver());
  db.run(`INSERT INTO source (id, pluginId, name, lang, supportsLatest) VALUES ('s', NULL, 'S', 'en', 1)`);
  const library = new LibraryStore(db);
  const sources = new FakeSourceGateway();
  const src = sources.add(new FakeSource({ id: 's' }));
  src.series = [{ ref: { url: '/a', title: 'A' }, details: { title: 'A', coverUrl: 'https://img.test/a.png' }, chapters: [3, 2, 1].map((n) => ({ url: `/a/${n}`, name: `${n}`, number: n })) }];
  const requests: string[] = [];
  const covers = new CoverStore({
    fs: new NodeFileSystem(),
    dir: () => dir,
    library,
    sources,
    fetchBytes: async (req) => {
      requests.push(req.url);
      if (!online) throw new Error('offline');
      return PNG;
    },
  });
  const series = new SeriesService({ library, sources, covers });
  const id = series.open('s', { url: '/a', title: 'A' });
  await series.refresh(id);
  return { dir, library, series, id, requests, covers };
}

const settle = () => new Promise((r) => setTimeout(r, 20));

describe('@req DAT-10 library covers are copied to persistent storage', () => {
  it('adding to the library stores the cover and library rows use it', async () => {
    const t = await setup();
    await t.series.addToLibrary(t.id);
    await settle();
    const files = await fsp.readdir(t.dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f]{40}\.png$/);
    const item = t.library.library({ sort: { by: 'title', desc: false }, filter: { downloaded: 'ignore', unread: 'ignore', started: 'ignore', bookmarked: 'ignore', completed: 'ignore' }, sources: [], search: '' })[0]!;
    expect(item.coverUrl).toBe(`file://${path.join(t.dir, files[0]!)}`);
  });

  it('prune removes covers of series that left the library, keeps the rest', async () => {
    const t = await setup();
    await t.series.addToLibrary(t.id);
    await settle();
    await fsp.writeFile(path.join(t.dir, 'stray.png'), PNG);
    expect(await t.covers.prune()).toBe(1); // only the stray file
    expect(await fsp.readdir(t.dir)).toHaveLength(1);
    t.library.setInLibrary([t.id], false);
    expect(await t.covers.prune()).toBe(1);
    expect(await fsp.readdir(t.dir)).toEqual([]);
    expect(t.library.getSeries(t.id)!.coverUrl).toBe('https://img.test/a.png');
  });

  it('offline: keeps the remote cover', async () => {
    const t = await setup(false);
    await t.series.addToLibrary(t.id);
    await settle();
    expect(await fsp.readdir(t.dir)).toEqual([]);
    expect(t.requests).toEqual(['https://img.test/a.png']);
  });
});

describe('auto download and download ahead', () => {
  it('only library series; next N unread after the opened chapter', async () => {
    const t = await setup();
    const chapters = t.library.getChapters(t.id).sort((a, b) => a.number - b.number);
    const summary = { refreshed: 1, newChapters: 1, updated: [{ mangaId: t.id, title: 'A', added: [chapters[2]!.id] }], failures: [], skipped: 0, cancelled: false };
    expect(newChaptersToQueue(summary, t.library, true)).toEqual([]);
    expect(aheadToQueue(t.library, chapters[0]!, 2, () => false)).toEqual([]);
    t.library.setInLibrary([t.id], true);
    expect(newChaptersToQueue(summary, t.library, false)).toEqual([]);
    expect(newChaptersToQueue(summary, t.library, true)).toEqual([chapters[2]!.id]);
    expect(aheadToQueue(t.library, chapters[0]!, 2, () => false)).toEqual([chapters[1]!.id, chapters[2]!.id]);
    expect(aheadToQueue(t.library, chapters[0]!, 2, (id) => id === chapters[1]!.id)).toEqual([chapters[2]!.id]);
  });
});

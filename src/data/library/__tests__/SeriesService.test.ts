/**
 * @jest-environment node
 */
import { SeriesService } from '../../../domain/library/SeriesService';
import { SourceError } from '../../../domain/sources/errors';
import { FakeSource, FakeSourceGateway } from '../../../domain/sources/testing/FakeSource';
import { initDatabase } from '../../db/openDatabase';
import { openNodeDriver } from '../../db/testing/nodeDriver';
import { LibraryStore } from '../LibraryStore';

function setup() {
  const db = initDatabase(openNodeDriver());
  for (const id of ['a', 'b', 'c']) db.run('INSERT INTO source (id, pluginId, name, lang, supportsLatest) VALUES (?, NULL, ?, ?, 1)', [id, id.toUpperCase(), 'en']);
  let t = 1_000_000;
  const now = () => t;
  const library = new LibraryStore(db, now);
  const sources = new FakeSourceGateway();
  const a = sources.add(new FakeSource({ id: 'a' }));
  const b = sources.add(new FakeSource({ id: 'b' }), { available: false }); // disabled / missing
  sources.add(new FakeSource({ id: 'c' }));
  a.series = [
    { ref: { url: '/one', title: 'One' }, details: { title: 'One', status: 'ongoing', author: 'Au' }, chapters: [{ url: '/1', name: 'Chapter 1' }] },
    { ref: { url: '/done', title: 'Done' }, details: { title: 'Done', status: 'completed' }, chapters: [{ url: '/1', name: 'Chapter 1' }] },
  ];
  b.series = [{ ref: { url: '/x', title: 'X' } }];
  const service = new SeriesService({ library, sources, now, concurrency: 2 });
  return { db, library, sources, a, b, service, advance: (ms: number) => (t += ms) };
}

describe('@req DET-03 automatic refresh rules', () => {
  it('first open fetches; stale library series refresh per setting; otherwise no fetch', async () => {
    const { service, library, advance } = setup();
    const id = service.open('a', { url: '/one', title: 'One' });
    const s0 = library.getSeries(id)!;
    expect(service.needsAutoRefresh(s0, 0, false, 12)).toBe(true);
    await service.refresh(id);
    const s1 = library.getSeries(id)!;
    expect(s1.author).toBe('Au');
    expect(service.needsAutoRefresh(s1, 1, false, 12)).toBe(false);
    expect(service.needsAutoRefresh(s1, 1, true, 12)).toBe(false);
    advance(13 * 3_600_000);
    expect(service.needsAutoRefresh(s1, 1, true, 12)).toBe(true);
    expect(service.needsAutoRefresh(s1, 1, false, 12)).toBe(false);
    expect(service.needsAutoRefresh(s1, 1, true, 0)).toBe(false);
  });

  it('a failed refresh writes nothing', async () => {
    const { service, library, a } = setup();
    const id = service.open('a', { url: '/one', title: 'One' });
    a.failNext.getChapters = new SourceError('NETWORK');
    await expect(service.refresh(id)).rejects.toMatchObject({ code: 'NETWORK' });
    expect(library.getSeries(id)!.detailsFetchedAt).toBe(0);
    expect(library.getChapters(id)).toEqual([]);
  });
});

describe('@req DET-06 add to library', () => {
  it('sets dateAdded, refreshes when never fetched, and reports a duplicate title', async () => {
    const { service, library, db } = setup();
    db.run(`INSERT INTO manga (sourceId, url, title, inLibrary) VALUES ('c', '/o', 'one', 1)`);
    const id = service.open('a', { url: '/one', title: 'One' });
    const { duplicate } = await service.addToLibrary(id);
    expect(duplicate).toEqual({ title: 'one', sourceName: 'C' });
    expect(library.getSeries(id)).toMatchObject({ inLibrary: true, dateAdded: 1_000_000 });
    await new Promise((r) => setTimeout(r, 0));
    expect(library.getChapters(id)).toHaveLength(1);
  });
});

describe('@req LIB-08 library refresh', () => {
  it('skips missing, disabled and (by setting) completed series', async () => {
    const { service, library } = setup();
    const ids = [service.open('a', { url: '/one', title: 'One' }), service.open('a', { url: '/done', title: 'Done' }), service.open('b', { url: '/x', title: 'X' })];
    library.applyDetails(ids[1]!, { status: 'completed' });
    library.setInLibrary(ids, true);
    const progress: number[] = [];
    const r = await service.refreshLibrary({ skipCompleted: true, onProgress: (p) => progress.push(p.done) });
    expect(r).toMatchObject({ refreshed: 1, skipped: 2, newChapters: 1, failures: [], cancelled: false });
    expect(r.updated).toEqual([expect.objectContaining({ title: 'One' })]);
    expect(progress.at(-1)).toBe(1);
    const all = await service.refreshLibrary({ skipCompleted: false });
    expect(all.refreshed).toBe(2);
  });

  it('collects failures and can be cancelled', async () => {
    const { service, library, a } = setup();
    const ids = [service.open('a', { url: '/one', title: 'One' }), service.open('a', { url: '/done', title: 'Done' })];
    library.setInLibrary(ids, true);
    a.failNext.getMangaDetails = new SourceError('PARSE');
    const r = await service.refreshLibrary({ skipCompleted: false });
    expect(r.failures).toEqual([expect.objectContaining({ error: expect.objectContaining({ code: 'PARSE' }) })]);
    const ac = new AbortController();
    ac.abort();
    const c = await service.refreshLibrary({ skipCompleted: false, signal: ac.signal });
    expect(c).toMatchObject({ cancelled: true, refreshed: 0 });
  });
});

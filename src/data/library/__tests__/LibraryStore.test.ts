/**
 * @jest-environment node
 */
import { allIgnoreFilter } from '../../../domain/library/defaults';
import type { LibraryQuery } from '../../../domain/library/types';
import { initDatabase } from '../../db/openDatabase';
import { openNodeDriver } from '../../db/testing/nodeDriver';
import { LibraryStore } from '../LibraryStore';

function setup() {
  const db = initDatabase(openNodeDriver());
  db.run(`INSERT INTO source (id, pluginId, name, lang, supportsLatest) VALUES ('a/en', NULL, 'Alpha', 'en', 1), ('b/en', NULL, 'Bravo', 'en', 1)`);
  let t = 1000;
  const store = new LibraryStore(db, () => ++t);
  return { db, store };
}

const query = (over: Partial<LibraryQuery> = {}): LibraryQuery => ({
  sort: { by: 'title', desc: false },
  filter: allIgnoreFilter(),
  sources: [],
  search: '',
  ...over,
});

describe('@req DAT-03 one row per (sourceId, url)', () => {
  it('upserts instead of duplicating and keeps fetched details', () => {
    const { store } = setup();
    const a = store.upsertFromRef('a/en', { url: '/s/1', title: 'One' });
    store.applyDetails(a, { title: 'One (full)' });
    const b = store.upsertFromRef('a/en', { url: '/s/1', title: 'One', coverUrl: 'https://x.test/c.jpg' });
    expect(b).toBe(a);
    expect(store.getSeries(a)).toMatchObject({ title: 'One (full)', coverUrl: 'https://x.test/c.jpg' });
    expect(store.upsertFromRef('b/en', { url: '/s/1', title: 'One' })).not.toBe(a);
  });
});

describe('@req PLG-10 details merge', () => {
  it('undefined keeps, empty clears, title never cleared', () => {
    const { store } = setup();
    const id = store.upsertFromRef('a/en', { url: '/s', title: 'T' });
    store.applyDetails(id, { author: 'Au', description: 'D', genres: ['x'], status: 'ongoing' });
    store.applyDetails(id, { author: undefined, description: '', genres: [], title: '' });
    expect(store.getSeries(id)).toMatchObject({ title: 'T', author: 'Au', description: null, genres: [], status: 'ongoing' });
    expect(store.getSeries(id)!.detailsFetchedAt).toBeGreaterThan(0);
  });
});

describe('@req DAT-06 chapter sync', () => {
  it('inserts, updates, soft-removes and never touches read state', () => {
    const { db, store } = setup();
    const id = store.upsertFromRef('a/en', { url: '/s', title: 'T' });
    const first = store.syncChapters(id, [
      { url: '/c3', name: 'Chapter 3' },
      { url: '/c2', name: 'Chapter 2' },
      { url: '/c1', name: 'Chapter 1' },
    ]);
    expect(first.added).toHaveLength(3);
    const [c3, c2, c1] = store.getChapters(id);
    expect(c3).toMatchObject({ url: '/c3', number: 3, sourceOrder: 0 });
    store.setRead([c2!.id], true);
    db.run('INSERT INTO history (chapterId, lastReadAt) VALUES (?, 1)', [c1!.id]);

    const second = store.syncChapters(id, [
      { url: '/c4', name: 'Chapter 4' },
      { url: '/c2', name: 'Chapter 2 (fixed)', number: 2 },
    ]);
    expect(second.added).toHaveLength(1);
    expect(second.updated).toBe(1);
    expect(second.removed).toBe(2);
    const after = store.getChapters(id);
    const byUrl = Object.fromEntries(after.map((c) => [c.url, c]));
    expect(byUrl['/c2']).toMatchObject({ name: 'Chapter 2 (fixed)', read: true, sourceOrder: 1, removedAt: 0 });
    expect(byUrl['/c4']).toMatchObject({ sourceOrder: 0, read: false });
    expect(byUrl['/c1']!.removedAt).toBeGreaterThan(0); // kept: has history
    expect(byUrl['/c3']).toBeUndefined(); // no download or history: deleted

    // A chapter that comes back is restored.
    store.syncChapters(id, [{ url: '/c1', name: 'Chapter 1' }]);
    expect(store.getChapters(id).find((c) => c.url === '/c1')!.removedAt).toBe(0);
  });

  it('a failure part-way leaves no partial rows (DAT-01)', () => {
    const { store } = setup();
    const id = store.upsertFromRef('a/en', { url: '/s', title: 'T' });
    expect(() => store.syncChapters(id, [{ url: '/a', name: 'A' }, { url: '/b', name: null as unknown as string }])).toThrow();
    expect(store.getChapters(id)).toEqual([]);
  });
});

describe('@req DAT-07 read state carry-over', () => {
  it('a re-URLed read chapter with the same number is read', () => {
    const { db, store } = setup();
    const id = store.upsertFromRef('a/en', { url: '/s', title: 'T' });
    store.syncChapters(id, [{ url: '/old-5', name: 'Chapter 5' }]);
    const old = store.getChapters(id)[0]!;
    store.setRead([old.id], true);
    db.run('INSERT INTO history (chapterId, lastReadAt) VALUES (?, 1)', [old.id]);
    store.syncChapters(id, [{ url: '/new-5', name: 'Chapter 5' }, { url: '/new-6', name: 'Chapter 6' }]);
    const now = store.getChapters(id);
    expect(now.find((c) => c.url === '/new-5')!.read).toBe(true);
    expect(now.find((c) => c.url === '/new-6')!.read).toBe(false);
  });
});

describe('@req DAT-02 uninstalling keeps library data', () => {
  it('series of a source with no plugin are listed as missing', () => {
    const { db, store } = setup();
    db.run(`UPDATE source SET pluginId = NULL WHERE id = 'a/en'`);
    const id = store.upsertFromRef('a/en', { url: '/s', title: 'T' });
    store.setInLibrary([id], true);
    expect(store.library(query())).toEqual([expect.objectContaining({ id, sourceMissing: true })]);
  });
});

function seedLibrary() {
  const s = setup();
  const { store, db } = s;
  const mk = (src: string, title: string, chapters: number, opts: { read?: number; downloaded?: number; completed?: boolean; genres?: string[] } = {}) => {
    const id = store.upsertFromRef(src, { url: `/${title}`, title });
    store.applyDetails(id, { genres: opts.genres ?? [], status: opts.completed ? 'completed' : 'ongoing' });
    store.syncChapters(id, Array.from({ length: chapters }, (_, i) => ({ url: `/${title}/${i}`, name: `Chapter ${i + 1}` })));
    const ch = store.getChapters(id);
    store.setRead(ch.slice(0, opts.read ?? 0).map((c) => c.id), true);
    for (const c of ch.slice(0, opts.downloaded ?? 0)) {
      db.run(`INSERT INTO download (chapterId, state, position, createdAt) VALUES (?, 'done', 0, 0)`, [c.id]);
    }
    store.setInLibrary([id], true);
    return id;
  };
  const ids = {
    zeta: mk('a/en', 'Zeta', 3, { read: 3, downloaded: 1 }),
    alpha: mk('a/en', 'alpha', 2, { genres: ['Action'] }),
    beta: mk('b/en', 'Bêta', 2, { read: 1, downloaded: 2, completed: true }),
    gamma: mk('b/en', 'Gamma', 3, { read: 1, genres: ['Action Comedy'] }),
  };
  return { ...s, ids };
}

describe('@req LIB-02 stable sort', () => {
  it('ties broken by title then id; direction honoured', () => {
    const { store } = seedLibrary();
    expect(store.library(query()).map((i) => i.title)).toEqual(['alpha', 'Bêta', 'Gamma', 'Zeta']);
    expect(store.library(query({ sort: { by: 'unreadCount', desc: true } })).map((i) => i.title)).toEqual(['alpha', 'Gamma', 'Bêta', 'Zeta']);
    expect(store.library(query({ sort: { by: 'totalChapters', desc: false } })).map((i) => i.title)).toEqual(['alpha', 'Bêta', 'Gamma', 'Zeta']);
  });
});

describe('@req LIB-03 filters', () => {
  it('Downloaded=include & Unread=exclude & sources {A,B}', () => {
    const { store } = seedLibrary();
    const f = { ...allIgnoreFilter(), downloaded: 'include' as const, unread: 'exclude' as const };
    expect(store.library(query({ filter: f, sources: ['a/en', 'b/en'] })).map((i) => i.title)).toEqual(['Zeta']);
    expect(store.library(query({ filter: { ...allIgnoreFilter(), completed: 'include' } })).map((i) => i.title)).toEqual(['Bêta']);
    expect(store.library(query({ sources: ['b/en'] })).map((i) => i.title)).toEqual(['Bêta', 'Gamma']);
  });
});

describe('@req LIB-04 search', () => {
  it('ignores case and diacritics; genre: matches tags exactly', () => {
    const { store } = seedLibrary();
    expect(store.library(query({ search: 'beta' })).map((i) => i.title)).toEqual(['Bêta']);
    expect(store.library(query({ search: 'genre:action' })).map((i) => i.title)).toEqual(['alpha']);
    expect(store.library(query({ search: 'action' })).map((i) => i.title)).toEqual(['alpha', 'Gamma']);
  });
});

describe('@req LIB-05 remove from library keeps data', () => {
  it('chapters, read state and history stay', () => {
    const { store, ids } = seedLibrary();
    store.setInLibrary([ids.zeta], false);
    expect(store.getSeries(ids.zeta)!.inLibrary).toBe(false);
    expect(store.getChapters(ids.zeta).every((c) => c.read)).toBe(true);
    expect(store.library(query()).map((i) => i.title)).not.toContain('Zeta');
  });
});

describe('@req LIB-06 bulk mark read in one transaction', () => {
  it('500 series, one change notification, under 500 ms', () => {
    const { store } = setup();
    const ids: number[] = [];
    for (let i = 0; i < 500; i++) {
      const id = store.upsertFromRef('a/en', { url: `/s${i}`, title: `S${i}` });
      store.syncChapters(id, [{ url: '/1', name: 'Chapter 1' }, { url: '/2', name: 'Chapter 2' }]);
      ids.push(id);
    }
    store.setInLibrary(ids, true);
    const listener = jest.fn();
    store.subscribe(listener);
    const t0 = performance.now();
    store.setSeriesRead(ids, true);
    expect(performance.now() - t0).toBeLessThan(500);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.library(query()).every((i) => i.unreadCount === 0)).toBe(true);
  });
});

it('duplicate title hint finds the same title from another source', () => {
  const { store, ids } = seedLibrary();
  const other = store.upsertFromRef('b/en', { url: '/z', title: 'zeta' });
  expect(store.sameTitleElsewhere(other)).toEqual({ title: 'Zeta', sourceName: 'Alpha' });
  expect(store.sameTitleElsewhere(ids.alpha)).toBeNull();
});

describe('@req DAT-04 garbage collection', () => {
  it('removes stale non-library series without history or downloads; keeps the rest', () => {
    const db = initDatabase(openNodeDriver());
    db.run(`INSERT INTO source (id, pluginId, name, lang, supportsLatest) VALUES ('a/en', NULL, 'Alpha', 'en', 1)`);
    let t = 0;
    const store = new LibraryStore(db, () => t);
    const stale = store.upsertFromRef('a/en', { url: '/stale', title: 'Stale' });
    const inLib = store.upsertFromRef('a/en', { url: '/lib', title: 'Lib' });
    store.setInLibrary([inLib], true);
    const withHistory = store.upsertFromRef('a/en', { url: '/hist', title: 'Hist' });
    store.syncChapters(withHistory, [{ url: '/1', name: 'Chapter 1' }]);
    db.run('INSERT INTO history (chapterId, lastReadAt) VALUES (?, 0)', [store.getChapters(withHistory)[0]!.id]);
    const withDownload = store.upsertFromRef('a/en', { url: '/dl', title: 'Dl' });
    store.syncChapters(withDownload, [{ url: '/1', name: 'Chapter 1' }]);
    db.run(`INSERT INTO download (chapterId, state, position, createdAt) VALUES (?, 'done', 0, 0)`, [store.getChapters(withDownload)[0]!.id]);
    t = 8 * 24 * 3_600_000;
    const recent = store.upsertFromRef('a/en', { url: '/recent', title: 'Recent' });
    expect(store.collectGarbage()).toBe(1);
    expect(store.getSeries(stale)).toBeNull();
    for (const id of [inLib, withHistory, withDownload, recent]) expect(store.getSeries(id)).not.toBeNull();
  });
});

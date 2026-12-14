/**
 * @jest-environment node
 */
import { ProgressTracker, type DeleteAfterRead } from '../../../domain/reader/ProgressTracker';
import { initDatabase } from '../../db/openDatabase';
import { openNodeDriver } from '../../db/testing/nodeDriver';
import { LibraryStore } from '../LibraryStore';

function setup() {
  const db = initDatabase(openNodeDriver());
  db.run(`INSERT INTO source (id, pluginId, name, lang, supportsLatest) VALUES ('a/en', NULL, 'Alpha', 'en', 1)`);
  db.run(`INSERT INTO plugin (id, repoId, name, version, apiVersion, lang, nsfw, sha256, bundlePath, installedAt, enabled)
          VALUES ('a', NULL, 'A', '1.0.0', '1.0.0', 'en', 0, 'x', 'p', 0, 1)`);
  db.run(`UPDATE source SET pluginId = 'a' WHERE id = 'a/en'`);
  let t = 1000;
  const clock = { t: 0 };
  const store = new LibraryStore(db, () => ++t);
  const series = (title: string, n = 3) => {
    const id = store.upsertFromRef('a/en', { url: `/${title}`, title });
    store.syncChapters(
      id,
      Array.from({ length: n }, (_, i) => ({ url: `/${title}/${n - i}`, name: `Ch ${n - i}`, number: n - i })),
    );
    const chapters = store.getChapters(id).sort((a, b) => a.number - b.number);
    return { id, chapters };
  };
  return { db, store, series, clock };
}

describe('@req HIS-01 one row per series, newest first, paged and searchable', () => {
  it('lists the most recent chapter per series', () => {
    const { store, series } = setup();
    const a = series('Ámber');
    const b = series('Birch');
    store.touchHistory(a.chapters[0]!.id, 100);
    store.touchHistory(a.chapters[1]!.id, 300);
    store.touchHistory(b.chapters[2]!.id, 200);
    const rows = store.history({ search: '', limit: 50, offset: 0 });
    expect(rows.map((r) => [r.title, r.chapterId])).toEqual([
      ['Ámber', a.chapters[1]!.id],
      ['Birch', b.chapters[2]!.id],
    ]);
    expect(store.history({ search: 'amber', limit: 50, offset: 0 }).map((r) => r.title)).toEqual(['Ámber']);
    expect(store.history({ search: '', limit: 1, offset: 1 }).map((r) => r.title)).toEqual(['Birch']);
    expect(rows[0]!.sourceMissing).toBe(false);
  });
});

describe('@req HIS-03 removing history keeps read state and progress', () => {
  it('remove entry, remove series, clear all', () => {
    const { store, series } = setup();
    const a = series('A');
    const [c1, c2] = a.chapters;
    store.saveProgress(c1!.id, { read: true });
    store.saveProgress(c2!.id, { lastPageRead: 5 });
    store.touchHistory(c1!.id, 1);
    store.touchHistory(c2!.id, 2);
    store.removeHistory([c2!.id]);
    expect(store.history({ search: '', limit: 50, offset: 0 })[0]!.chapterId).toBe(c1!.id);
    store.removeSeriesHistory(a.id);
    expect(store.history({ search: '', limit: 50, offset: 0 })).toEqual([]);
    store.touchHistory(c1!.id, 3);
    store.clearHistory();
    expect(store.history({ search: '', limit: 50, offset: 0 })).toEqual([]);
    expect(store.getChapter(c1!.id)).toMatchObject({ read: true });
    expect(store.getChapter(c2!.id)).toMatchObject({ read: false, lastPageRead: 5 });
  });
});

describe('@req HIS-04 history survives library removal and missing sources', () => {
  it('keeps rows and flags missing source', () => {
    const { db, store, series } = setup();
    const a = series('A');
    store.setInLibrary([a.id], true);
    store.touchHistory(a.chapters[0]!.id, 1);
    store.setInLibrary([a.id], false);
    db.run(`UPDATE source SET pluginId = NULL`);
    const rows = store.history({ search: '', limit: 50, offset: 0 });
    expect(rows).toHaveLength(1);
    expect(rows[0]!.sourceMissing).toBe(true);
  });
});

describe('@req RDR-01 per-series reader mode', () => {
  it('saves and resets the override', () => {
    const { store, series } = setup();
    const a = series('A');
    store.setReaderMode(a.id, 'webtoon');
    expect(store.getSeries(a.id)!.readerMode).toBe('webtoon');
    store.setReaderMode(a.id, null);
    expect(store.getSeries(a.id)!.readerMode).toBeNull();
  });
});

function tracker(store: LibraryStore, o: { incognito?: boolean; deleteAfterRead?: DeleteAfterRead } = {}) {
  const clock = { t: 10_000 };
  const timers: { fn: () => void; at: number }[] = [];
  const deleted: number[][] = [];
  const tr = new ProgressTracker({
    library: store,
    incognito: () => o.incognito ?? false,
    deleteAfterRead: () => o.deleteAfterRead ?? 'off',
    onDeleteDownloads: (ids) => deleted.push(ids),
    now: () => clock.t,
    setTimer: (fn, ms) => {
      const h = { fn, at: clock.t + ms };
      timers.push(h);
      return h;
    },
    clearTimer: (h) => {
      const i = timers.indexOf(h as (typeof timers)[number]);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  const advance = (ms: number) => {
    clock.t += ms;
    for (const h of [...timers]) {
      if (h.at <= clock.t) {
        timers.splice(timers.indexOf(h), 1);
        h.fn();
      }
    }
  };
  return { tr, advance, clock, deleted };
}

describe('@req RDR-11 debounced progress', () => {
  it('writes 500 ms after the last change and immediately on pause', () => {
    const { store, series } = setup();
    const c = series('A').chapters[0]!;
    const { tr, advance } = tracker(store);
    tr.begin(c, 20);
    tr.page(3, 20);
    advance(300);
    tr.page(4, 20);
    advance(300);
    expect(store.getChapter(c.id)!.lastPageRead).toBe(0);
    advance(250);
    expect(store.getChapter(c.id)).toMatchObject({ lastPageRead: 4, pageCount: 20 });
    tr.page(7, 20);
    tr.pause();
    expect(store.getChapter(c.id)!.lastPageRead).toBe(7);
  });
});

describe('@req RDR-12 read on last page', () => {
  it('marks read, resets lastPageRead and queues delete-after-read on leaving', () => {
    const { store, series } = setup();
    const [c1, c2] = series('A').chapters;
    const { tr, deleted } = tracker(store, { deleteAfterRead: 'last' });
    tr.begin(c1!, 10);
    tr.page(5, 10);
    tr.flush();
    tr.page(9, 10);
    expect(store.getChapter(c1!.id)).toMatchObject({ read: true, lastPageRead: 0 });
    expect(deleted).toEqual([]); // never while still on it
    tr.begin(c2!, 10);
    expect(deleted).toEqual([[c1!.id]]);
  });

  it('secondLast deletes the previous read chapter', () => {
    const { store, series } = setup();
    const [c1, c2] = series('A').chapters;
    store.saveProgress(c1!.id, { read: true });
    const { tr, deleted } = tracker(store, { deleteAfterRead: 'secondLast' });
    tr.begin(c2!, 3);
    tr.page(2, 3);
    tr.end();
    expect(deleted).toEqual([[c1!.id]]);
  });
});

describe('@req RDR-13 history and duration; incognito writes nothing', () => {
  it('upserts lastReadAt on open and adds foreground time on leave', () => {
    const { db, store, series } = setup();
    const c = series('A').chapters[0]!;
    const { tr, advance } = tracker(store);
    tr.begin(c, 5);
    advance(4000);
    tr.pause();
    advance(60_000); // background time not counted
    tr.resume();
    advance(1000);
    tr.end();
    expect(db.get<{ readDurationMs: number; lastReadAt: number }>('SELECT * FROM history WHERE chapterId = ?', [c.id])).toMatchObject({
      readDurationMs: 5000,
      lastReadAt: 10_000,
    });
  });

  it('incognito saves no history and no progress', () => {
    const { store, series } = setup();
    const c = series('A').chapters[0]!;
    const { tr, advance } = tracker(store, { incognito: true });
    tr.begin(c, 5);
    tr.page(2, 5);
    advance(1000);
    tr.page(4, 5);
    tr.end();
    expect(store.history({ search: '', limit: 50, offset: 0 })).toEqual([]);
    expect(store.getChapter(c.id)).toMatchObject({ read: false, lastPageRead: 0 });
  });
});

describe('@req HIS-05 reading time per chapter, per series and overall', () => {
  it('adds time to the chapter, its series and the overall total; removing history keeps the totals', () => {
    const { store, series } = setup();
    const a = series('Ash');
    const b = series('Beech');
    let changes = 0;
    store.subscribe(() => changes++);
    store.touchHistory(a.chapters[0]!.id, 100);
    store.touchHistory(a.chapters[1]!.id, 200);
    store.touchHistory(b.chapters[0]!.id, 300);
    store.addReadDuration(a.chapters[0]!.id, 60_000);
    store.addReadDuration(a.chapters[1]!.id, 30_000.4);
    store.addReadDuration(b.chapters[0]!.id, 15_000);
    store.addReadDuration(b.chapters[0]!.id, 0); // ignored
    expect(changes).toBeGreaterThanOrEqual(6);

    expect(store.getChapters(a.id).find((c) => c.id === a.chapters[0]!.id)?.readDurationMs).toBe(60_000);
    expect(store.getSeries(a.id)?.readDurationMs).toBe(90_000);
    expect(store.history({ search: '', limit: 50, offset: 0 }).map((r) => [r.title, r.readDurationMs])).toEqual([
      ['Beech', 15_000],
      ['Ash', 90_000],
    ]);
    expect(store.totalReadMs()).toBe(105_000);

    store.clearHistory();
    expect(store.getChapters(a.id).every((c) => c.readDurationMs === 0)).toBe(true);
    expect(store.getSeries(a.id)?.readDurationMs).toBe(90_000);
    expect(store.totalReadMs()).toBe(105_000);
  });

  it('the migration backfills series and overall totals from existing history', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { migrations } = require('../../db/migrations') as typeof import('../../db/migrations');
    const db = openNodeDriver();
    for (const m of migrations.filter((x) => x.version < 5)) db.exec(m.sql);
    db.run(`INSERT INTO manga (id, sourceId, url, title) VALUES (1, 'local', '/a', 'A')`);
    db.run(`INSERT INTO chapter (id, mangaId, url, name, number, sourceOrder, dateFetched) VALUES (10, 1, '/a/1', '1', 1, 0, 0), (11, 1, '/a/2', '2', 2, 1, 0)`);
    db.run(`INSERT INTO history (chapterId, lastReadAt, readDurationMs) VALUES (10, 1, 4000), (11, 2, 6000)`);
    db.exec(migrations.find((x) => x.version === 5)!.sql);
    expect(db.get<{ v: number }>('SELECT readDurationMs AS v FROM manga WHERE id = 1')?.v).toBe(10_000);
    expect(db.get<{ v: number }>('SELECT ms AS v FROM read_total WHERE id = 1')?.v).toBe(10_000);
  });
});

/**
 * @jest-environment node
 */
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { Downloader } from '../../../domain/downloads/Downloader';
import type { PageFetcher } from '../../../domain/downloads/types';
import { readZipEntries } from '../../../domain/files/zip';
import { SourceError } from '../../../domain/sources/errors';
import { FakeSource, FakeSourceGateway } from '../../../domain/sources/testing/FakeSource';
import { initDatabase } from '../../db/openDatabase';
import { openNodeDriver } from '../../db/testing/nodeDriver';
import { NodeFileSystem } from '../../files/testing/nodeFileSystem';
import { LibraryStore } from '../../library/LibraryStore';
import { DownloadStore } from '../DownloadStore';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

async function setup(
  over: Partial<{ cbz: boolean; comicInfo: boolean; keepBookmarked: boolean; concurrent: number }> = {},
  extra: { tiles?: boolean; descramble?: (uri: string, t: { cols: number; rows: number; order: number[] }) => Promise<boolean> } = {},
) {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'rnyomi-dl-'));
  const db = initDatabase(openNodeDriver());
  const library = new LibraryStore(db);
  const repo = new DownloadStore(db);
  const sources = new FakeSourceGateway();
  const srcs = ['a', 'b'].map((id) => {
    db.run('INSERT INTO source (id, pluginId, name, lang, supportsLatest) VALUES (?, NULL, ?, ?, 1)', [id, `Source ${id.toUpperCase()}`, 'en']);
    return sources.add(new FakeSource({ id, name: `Source ${id.toUpperCase()}` }));
  });
  const mk = (sourceId: string, title: string, n: number) => {
    const id = library.upsertFromRef(sourceId, { url: `/${title}`, title });
    library.applyDetails(id, { title, author: 'Ann & Bo', genres: ['Action'] });
    library.syncChapters(id, Array.from({ length: n }, (_, i) => ({ url: `/${title}/${n - i}`, name: `Chapter ${n - i}`, number: n - i })));
    return { id, chapters: library.getChapters(id).sort((x, y) => x.number - y.number) };
  };
  const calls: string[] = [];
  const failures = new Map<string, SourceError[]>();
  let inflight = 0;
  let maxInflight = 0;
  const gates: (() => void)[] = [];
  let gated = false;
  const fetcher: PageFetcher = {
    async fetch(_sourceId, page) {
      const url = page.imageUrl!;
      calls.push(url);
      inflight++;
      maxInflight = Math.max(maxInflight, inflight);
      try {
        if (gated) await new Promise<void>((r) => gates.push(r));
        const f = failures.get(url)?.shift();
        if (f) throw f;
        return { bytes: PNG, mime: 'image/png', ...(extra.tiles ? { tiles: { cols: 2, rows: 1, order: [1, 0] } } : {}) };
      } finally {
        inflight--;
      }
    },
  };
  const fs = new NodeFileSystem();
  const sleeps: number[] = [];
  const net = { connected: true, metered: false };
  const settings = { cbz: false, comicInfo: true, keepBookmarked: true, concurrent: 2, wifiOnly: false, ...over };
  const dl = new Downloader({
    repo,
    library,
    sources,
    fetcher,
    fs,
    root: () => path.join(tmp, 'rnyomi', 'downloads'),
    settings: {
      concurrentSources: () => settings.concurrent,
      pagesPerChapter: () => 3,
      saveAsCbz: () => settings.cbz,
      writeComicInfo: () => settings.comicInfo,
      keepBookmarked: () => settings.keepBookmarked,
      wifiOnly: () => settings.wifiOnly,
    },
    network: () => net,
    sleep: async (ms) => void sleeps.push(ms),
    recheckMs: 10,
    ...(extra.descramble ? { descramble: extra.descramble } : {}),
  });
  return {
    tmp, db, library, repo, dl, fs, srcs, mk, calls, failures, sleeps, net, settings,
    gate: () => (gated = true),
    release: () => {
      gated = false;
      gates.splice(0).forEach((g) => g());
    },
    maxInflight: () => maxInflight,
  };
}

const settle = async (dl: Downloader) => {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 5));
    await dl.idle();
  }
};

describe('@req DL-01 enqueue is idempotent', () => {
  it('no-op for queued/done; error → queued', async () => {
    const t = await setup();
    const s = t.mk('a', 'One', 2);
    const [c1] = s.chapters;
    t.dl.pause();
    expect(t.dl.enqueue([c1!.id])).toEqual([c1!.id]);
    expect(t.dl.enqueue([c1!.id])).toEqual([]);
    t.repo.setState(c1!.id, 'error', { error: 'NETWORK' });
    expect(t.dl.enqueue([c1!.id])).toEqual([c1!.id]);
    expect(t.repo.get(c1!.id)).toMatchObject({ state: 'queued', error: null });
  });
});

describe('@req DL-04 per-chapter algorithm', () => {
  it('writes NNN pages, ComicInfo, .complete and marks done', async () => {
    const t = await setup();
    const s = t.mk('a', 'One: Two?', 1);
    const c = s.chapters[0]!;
    t.dl.enqueue([c.id]);
    await settle(t.dl);
    const row = t.repo.get(c.id)!;
    expect(row).toMatchObject({ state: 'done', pagesDone: 5, pagesTotal: 5 });
    expect(row.path).toBe(path.join(t.tmp, 'rnyomi/downloads/Source A/One_ Two_/Chapter 1'));
    const files = (await fsp.readdir(row.path!)).sort();
    expect(files).toEqual(['.complete', '001.png', '002.png', '003.png', '004.png', '005.png', 'ComicInfo.xml']);
    expect(await fsp.readFile(path.join(row.path!, 'ComicInfo.xml'), 'utf8')).toContain('<Writer>Ann &amp; Bo</Writer>');
    expect(t.library.getChapter(c.id)!.downloaded).toBe(true);
  });

  it('retries retryable failures with 1/4/10 s backoff', async () => {
    const t = await setup();
    const c = t.mk('a', 'One', 1).chapters[0]!;
    t.failures.set(`https://fake.test${c.url}/2.png`, [new SourceError('NETWORK'), new SourceError('HTTP', 'HTTP 503')]);
    t.dl.enqueue([c.id]);
    await settle(t.dl);
    expect(t.sleeps).toEqual([1000, 4000]);
    expect(t.repo.get(c.id)!.state).toBe('done');
  });

  it('saves as CBZ when enabled', async () => {
    const t = await setup({ cbz: true });
    const c = t.mk('a', 'One', 1).chapters[0]!;
    t.dl.enqueue([c.id]);
    await settle(t.dl);
    const row = t.repo.get(c.id)!;
    expect(row.path!.endsWith('Chapter 1.cbz')).toBe(true);
    const entries = await readZipEntries((o, l) => t.fs.readRange(row.path!, o, l), row.bytes);
    expect(entries.map((e) => e.name).sort()).toEqual(['001.png', '002.png', '003.png', '004.png', '005.png', 'ComicInfo.xml']);
    expect(await t.fs.exists(`${row.path!.replace(/\.cbz$/, '')}_tmp`)).toBe(false);
  });
});

describe('@req DL-05 never done unless every page succeeded', () => {
  it('a page failing after retries → error with code; temp kept; retry fetches only the missing page', async () => {
    const t = await setup();
    const c = t.mk('a', 'One', 1).chapters[0]!;
    const bad = `https://fake.test${c.url}/3.png`;
    t.failures.set(bad, [0, 1, 2, 3].map(() => new SourceError('NETWORK')));
    t.dl.enqueue([c.id]);
    await settle(t.dl);
    expect(t.repo.get(c.id)).toMatchObject({ state: 'error', error: 'NETWORK' });
    expect(t.library.getChapter(c.id)!.downloaded).toBe(false);
    const saved = (await fsp.readdir(path.join(t.tmp, 'rnyomi/downloads/Source A/One/Chapter 1_tmp'))).filter((f) => f.endsWith('.png'));
    expect(saved.length).toBeGreaterThan(0);
    t.calls.length = 0;
    t.dl.retryFailed();
    await settle(t.dl);
    expect(t.calls).toContain(bad);
    expect(t.calls).toHaveLength(5 - saved.length);
    expect(t.repo.get(c.id)!.state).toBe('done');
  });
});

describe('@req DL-03 concurrency', () => {
  it('one chapter per source, sources in parallel, pages ≤ pagesPerChapter', async () => {
    const t = await setup({ concurrent: 2 });
    const a = t.mk('a', 'One', 2);
    const b = t.mk('b', 'Two', 1);
    t.gate();
    t.dl.enqueue([...a.chapters.map((c) => c.id), b.chapters[0]!.id]);
    await new Promise((r) => setTimeout(r, 10));
    expect(t.dl.getStatus().active.sort()).toEqual([a.chapters[0]!.id, b.chapters[0]!.id].sort());
    expect(t.maxInflight()).toBe(6);
    t.release();
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 5));
      t.release();
    }
    await settle(t.dl);
    expect(t.repo.queue()).toEqual([]);
  });
});

describe('@req DL-06 storage check', () => {
  it('pauses with STORAGE_FULL when < 100 MB free', async () => {
    const t = await setup();
    const c = t.mk('a', 'One', 1).chapters[0]!;
    t.fs.free = 50 * 1024 * 1024;
    t.dl.enqueue([c.id]);
    await settle(t.dl);
    expect(t.dl.getStatus()).toMatchObject({ paused: true, waiting: 'storage' });
    expect(t.repo.get(c.id)).toMatchObject({ state: 'queued', error: 'STORAGE_FULL' });
  });
});

describe('@req DL-07 network loss', () => {
  it('waits while offline and resumes automatically', async () => {
    const t = await setup();
    const c = t.mk('a', 'One', 1).chapters[0]!;
    t.net.connected = false;
    t.dl.enqueue([c.id]);
    await settle(t.dl);
    expect(t.dl.getStatus().waiting).toBe('network');
    expect(t.repo.get(c.id)!.state).toBe('queued');
    t.net.connected = true;
    await new Promise((r) => setTimeout(r, 30));
    await settle(t.dl);
    expect(t.repo.get(c.id)!.state).toBe('done');
  });

  it('networkChanged() stops active chapters on loss and resumes at once on return', async () => {
    const t = await setup();
    const c = t.mk('a', 'One', 1).chapters[0]!;
    t.gate();
    t.dl.enqueue([c.id]);
    await new Promise((r) => setTimeout(r, 10));
    t.net.connected = false;
    t.dl.networkChanged();
    t.release();
    await settle(t.dl);
    expect(t.repo.get(c.id)!.state).toBe('queued');
    expect(t.dl.getStatus().waiting).toBe('network');
    t.net.connected = true;
    t.dl.networkChanged();
    await settle(t.dl);
    expect(t.repo.get(c.id)!.state).toBe('done');
  });

  it('wifiOnly waits on a metered network', async () => {
    const t = await setup();
    t.settings.wifiOnly = true;
    t.net.metered = true;
    const c = t.mk('a', 'One', 1).chapters[0]!;
    t.dl.enqueue([c.id]);
    await settle(t.dl);
    expect(t.dl.getStatus().waiting).toBe('wifi');
    t.net.metered = false;
    t.dl.networkChanged();
    await settle(t.dl);
    expect(t.repo.get(c.id)!.state).toBe('done');
  });
});

describe('@req DL-07 connectivity mapping', () => {
  it('maps expo-network states', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { toNetStatus } = require('../../net/NetworkMonitor') as typeof import('../../net/NetworkMonitor');
    expect(toNetStatus({ type: 'WIFI' as never, isConnected: true })).toEqual({ connected: true, metered: false });
    expect(toNetStatus({ type: 'CELLULAR' as never, isConnected: true })).toEqual({ connected: true, metered: true });
    expect(toNetStatus({ type: 'NONE' as never, isConnected: false })).toMatchObject({ connected: false });
  });
});

describe('@req PLG-24 tiled pages are stored descrambled', () => {
  it('with native support the page is rewritten and no tiles.json is kept', async () => {
    const seen: string[] = [];
    const t = await setup({}, { tiles: true, descramble: async (uri, tl) => (seen.push(`${uri} ${tl.order.join(',')}`), true) });
    const c = t.mk('a', 'One', 1).chapters[0]!;
    t.dl.enqueue([c.id]);
    await settle(t.dl);
    const dir = path.join(t.tmp, 'rnyomi/downloads/Source A/One/Chapter 1');
    expect(await fsp.readdir(dir)).not.toContain('tiles.json');
    expect(seen.length).toBe(5);
    expect(seen.sort()[0]).toMatch(/^file:\/\/.*Chapter 1_tmp\/001\.png 1,0$/);
  });

  it('without it, pages stay scrambled with a tiles.json sidecar', async () => {
    const t = await setup({}, { tiles: true, descramble: async () => false });
    const c = t.mk('a', 'One', 1).chapters[0]!;
    t.dl.enqueue([c.id]);
    await settle(t.dl);
    const dir = path.join(t.tmp, 'rnyomi/downloads/Source A/One/Chapter 1');
    const tiles = JSON.parse(await fsp.readFile(path.join(dir, 'tiles.json'), 'utf8'));
    expect(tiles['001.png']).toEqual({ cols: 2, rows: 1, order: [1, 0] });
  });
});

describe('@req DL-08 cancel', () => {
  it('removes the row and temp files of an active download', async () => {
    const t = await setup();
    const c = t.mk('a', 'One', 1).chapters[0]!;
    t.gate();
    t.dl.enqueue([c.id]);
    await new Promise((r) => setTimeout(r, 10));
    await t.dl.cancel([c.id]);
    t.release();
    await settle(t.dl);
    expect(t.repo.get(c.id)).toBeNull();
    expect(await t.fs.exists(path.join(t.tmp, 'rnyomi/downloads/Source A/One/Chapter 1_tmp'))).toBe(false);
  });
});

describe('@req DL-09 delete after read keeps bookmarked chapters', () => {
  it('auto deletion skips bookmarks; manual deletes', async () => {
    const t = await setup();
    const [c1, c2] = t.mk('a', 'One', 2).chapters;
    t.dl.enqueue([c1!.id, c2!.id]);
    await settle(t.dl);
    t.library.setBookmark([c1!.id], true);
    await t.dl.deleteDownloads([c1!.id, c2!.id], { auto: true });
    expect(t.repo.get(c1!.id)!.state).toBe('done');
    expect(t.repo.get(c2!.id)).toBeNull();
    await t.dl.deleteDownloads([c1!.id]);
    expect(t.repo.get(c1!.id)).toBeNull();
    expect(await t.fs.exists(path.join(t.tmp, 'rnyomi/downloads/Source A/One/Chapter 1'))).toBe(false);
  });
});

describe('@req DAT-09 colliding chapter names', () => {
  it('appends _<chapterId>', async () => {
    const t = await setup();
    const id = t.library.upsertFromRef('a', { url: '/S', title: 'S' });
    t.library.syncChapters(id, [
      { url: '/S/x', name: 'Extra' },
      { url: '/S/y', name: 'extra' },
    ]);
    const [x, y] = t.library.getChapters(id);
    t.dl.enqueue([x!.id, y!.id]);
    await settle(t.dl);
    expect(t.repo.get(x!.id)!.path!.endsWith(`Extra_${x!.id}`)).toBe(true);
    expect(t.repo.get(y!.id)!.path!.endsWith(`extra_${y!.id}`)).toBe(true);
  });
});

describe('@req DAT-05 reconciliation', () => {
  it('drops rows with missing files and adopts complete chapters on disk', async () => {
    const t = await setup();
    const [c1, c2] = t.mk('a', 'One', 2).chapters;
    t.dl.enqueue([c1!.id, c2!.id]);
    await settle(t.dl);
    const p1 = t.repo.get(c1!.id)!.path!;
    await fsp.rm(p1, { recursive: true });
    t.repo.remove([c2!.id]); // files remain on disk, row lost
    expect(await t.dl.reconcile()).toEqual({ removed: 1, adopted: 1 });
    expect(t.repo.get(c1!.id)).toBeNull();
    expect(t.repo.get(c2!.id)!.state).toBe('done');
  });
});

describe('@req RDR-07 reading a downloaded chapter', () => {
  it('serves pages from disk', async () => {
    const t = await setup();
    const s = t.mk('a', 'One', 1);
    const c = s.chapters[0]!;
    t.dl.enqueue([c.id]);
    await settle(t.dl);
    const pages = await t.dl.pages(t.library.getSeries(s.id)!, t.library.getChapter(c.id)!);
    expect(pages).toHaveLength(5);
    expect((await pages![0]!.load()).uri).toMatch(/^file:\/\/.*001\.png$/);
  });
});

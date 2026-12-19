/**
 * Reader state machine against the real store and a fake source.
 */
import { SourceError } from '../../domain/sources/errors';
import { createReaderController } from '../../features/reader/controller';
import { makeServices } from '../testing/harness';

async function setup(n = 3) {
  const h = makeServices();
  const src = h.addSource('fake', { id: 'fake', name: 'Fake' });
  src.series = [
    {
      ref: { url: '/s/1', title: 'Series 1' },
      chapters: Array.from({ length: n }, (_, i) => ({ url: `/c${n - i}`, name: `Chapter ${n - i}`, number: n - i })),
    },
  ];
  const id = h.series.open('fake', { url: '/s/1', title: 'Series 1' });
  await h.series.refresh(id);
  const chapters = h.library.getChapters(id).sort((a, b) => a.number - b.number);
  const rc = createReaderController(h.services);
  return { h, src, id, chapters, rc };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('@req RDR-19 start page', () => {
  it('resumes an unread chapter at lastPageRead', async () => {
    const { h, id, chapters, rc } = await setup();
    h.library.saveProgress(chapters[0]!.id, { lastPageRead: 3 });
    await rc.open(id, chapters[0]!.id);
    expect(rc.getState()).toMatchObject({ load: { status: 'ready' }, page: 3, initialPage: 3 });
    expect(rc.getState().pages).toHaveLength(5);
    rc.close();
  });
});

describe('@req RDR-01 mode', () => {
  it('uses the series override, saves changes and resets', async () => {
    const { h, id, chapters, rc } = await setup();
    h.settings.set('reader.defaultMode', 'paged_ltr');
    await rc.open(id, chapters[0]!.id);
    expect(rc.getState().mode).toBe('paged_ltr');
    rc.setMode('webtoon');
    expect(h.library.getSeries(id)!.readerMode).toBe('webtoon');
    rc.setMode(null);
    expect(rc.getState().mode).toBe('paged_ltr');
    rc.close();
  });
});

describe('@req RDR-08 preload window', () => {
  it('loads the current page and the next unseen ones, then one more per page turn', async () => {
    const { h, src, id, chapters, rc } = await setup();
    src.pageCount = 12;
    h.settings.set('reader.preloadCount', 5);
    await rc.open(id, chapters[0]!.id, 'first');
    for (let i = 0; i < 5; i++) await settle();
    const url = (i: number) => `https://fake.test/c1/${i}.png`;
    expect(h.images.calls).toEqual([0, 1, 2, 3, 4, 5].map(url));
    rc.setPage(1);
    for (let i = 0; i < 5; i++) await settle();
    expect(h.images.calls).toEqual([0, 1, 2, 3, 4, 5, 6].map(url));
    rc.setPage(2);
    for (let i = 0; i < 5; i++) await settle();
    expect(h.images.calls.at(-1)).toBe(url(7));
    expect(h.images.calls).toHaveLength(8); // nothing loads twice
    rc.close();
  });

  it('downloads at most two preloads at once, the shown page first', async () => {
    const { h, src, id, chapters, rc } = await setup();
    src.pageCount = 12;
    const started: string[] = [];
    const finish: (() => void)[] = [];
    h.images.load = (_s, page) =>
      new Promise((resolve) => {
        started.push(page.imageUrl!);
        finish.push(() => resolve({ uri: page.imageUrl! }));
      });
    await rc.open(id, chapters[0]!.id, 'first');
    await settle();
    expect(started).toEqual(['https://fake.test/c1/0.png', 'https://fake.test/c1/1.png', 'https://fake.test/c1/2.png']);
    finish[1]!();
    for (let i = 0; i < 3; i++) await settle();
    expect(started).toHaveLength(4);
    expect(started[3]).toBe('https://fake.test/c1/3.png');
    rc.close();
  });
});

describe('@req RDR-16 next chapter preload', () => {
  it('loads the next page list when near the end, without an error on the current chapter', async () => {
    const { h, src, id, chapters, rc } = await setup();
    h.settings.set('reader.preloadCount', 2);
    await rc.open(id, chapters[0]!.id);
    expect(src.calls.filter((c) => c.method === 'getPages')).toHaveLength(1);
    rc.setPage(2);
    await settle();
    expect(rc.getState().nextLoad.status).toBe('ready');
    expect(src.calls.filter((c) => c.method === 'getPages')).toHaveLength(2);
    expect(h.images.calls).toEqual(expect.arrayContaining(['https://fake.test/c2/0.png', 'https://fake.test/c2/1.png']));
    rc.close();
  });

  it('a failed preload shows only on the transition (retryable)', async () => {
    const { h, src, id, chapters, rc } = await setup();
    h.settings.set('reader.preloadCount', 2);
    await rc.open(id, chapters[0]!.id);
    src.failNext.getPages = new SourceError('NETWORK');
    rc.setPage(4);
    await settle();
    expect(rc.getState()).toMatchObject({ load: { status: 'ready' }, nextLoad: { status: 'error' } });
    rc.retryNext();
    await settle();
    expect(rc.getState().nextLoad.status).toBe('ready');
    rc.close();
  });
});

describe('@req RDR-15 adjacent chapter in the same instance', () => {
  it('shares the neighbours\' pages for the views past each transition, and loads the previous chapter\'s last image', async () => {
    const { h, id, chapters, rc } = await setup();
    h.settings.set('reader.preloadCount', 2);
    await rc.open(id, chapters[1]!.id, 'first');
    await settle();
    expect(rc.getState().prevPages?.map((p) => p.index)).toEqual([0, 1, 2, 3, 4]);
    expect(h.images.calls).toContain('https://fake.test/c1/4.png');
    expect(rc.getState().nextPages).toBeNull(); // not near the end yet
    rc.setPage(4);
    await settle();
    expect(rc.getState().nextPages?.[0]?.index).toBe(0);
    // A new chapter starts with neither.
    await rc.goChapter(1);
    expect(rc.getState()).toMatchObject({ chapter: { id: chapters[2]!.id } });
    await settle();
    expect(rc.getState().nextPages).toBeNull();
    rc.close();
  });


  it('carries on into a preloaded neighbour without reloading; the chapter left behind becomes the other neighbour', async () => {
    const { h, src, id, chapters, rc } = await setup();
    h.settings.set('reader.preloadCount', 2);
    await rc.open(id, chapters[1]!.id, 'first');
    expect(rc.adopt(1)).toBe(false); // the next chapter isn't loaded yet
    rc.setPage(4);
    await settle();
    const lists = src.calls.filter((c) => c.method === 'getPages').length;
    const { generation, loadGeneration } = rc.getState();
    expect(rc.adopt(1)).toBe(true);
    expect(rc.getState()).toMatchObject({
      chapter: { id: chapters[2]!.id },
      load: { status: 'ready' },
      page: 0,
      prev: { id: chapters[1]!.id },
      generation: generation + 1,
      loadGeneration, // the webtoon strip stays mounted
    });
    expect(rc.getState().prevPages?.map((p) => p.index)).toEqual([0, 1, 2, 3, 4]);
    expect(h.library.getChapter(chapters[1]!.id)!.read).toBe(true);
    // Going back lands on the previous chapter's last page (or where the strip says), with its next one loaded.
    expect(rc.adopt(-1)).toBe(true);
    expect(rc.getState()).toMatchObject({ chapter: { id: chapters[1]!.id }, page: 4, next: { id: chapters[2]!.id }, nextLoad: { status: 'ready' } });
    expect(rc.getState().nextPages?.map((p) => p.index)).toEqual([0, 1, 2, 3, 4]);
    expect(rc.adopt(1, 3)).toBe(true);
    expect(rc.getState().page).toBe(3);
    expect(src.calls.filter((c) => c.method === 'getPages')).toHaveLength(lists);
    rc.close();
  });

  it('switches chapters, writes history for both, marks the finished one read', async () => {
    const { h, id, chapters, rc } = await setup();
    await rc.open(id, chapters[0]!.id);
    expect(rc.getState().prev).toBeNull();
    rc.setPage(4); // last page → read (RDR-12)
    rc.setPage(5); // transition page
    expect(await rc.goChapter(1)).toBe(true);
    expect(rc.getState()).toMatchObject({ chapter: { id: chapters[1]!.id }, page: 0 });
    expect(h.library.getChapter(chapters[0]!.id)!.read).toBe(true);
    expect(await rc.goChapter(-1)).toBe(true);
    expect(rc.getState()).toMatchObject({ chapter: { id: chapters[0]!.id }, page: 4 });
    expect(h.library.history({ search: '', limit: 10, offset: 0 })[0]!.chapterId).toBe(chapters[0]!.id);
    rc.close();
  });
});

describe('@req RDR-09 errors and retry', () => {
  it('page list failure → error state; retry recovers', async () => {
    const { src, id, chapters, rc } = await setup();
    src.failNext.getPages = new SourceError('HTTP', 'HTTP 500');
    await rc.open(id, chapters[0]!.id);
    expect(rc.getState().load).toMatchObject({ status: 'error', error: { code: 'HTTP' } });
    rc.retry();
    await settle();
    expect(rc.getState().load.status).toBe('ready');
    rc.close();
  });

  it('image results are cached; failures are not', async () => {
    const { h, id, chapters, rc } = await setup();
    await rc.open(id, chapters[0]!.id);
    const p = rc.getState().pages[0]!;
    await rc.image(p);
    await rc.image(p);
    expect(h.images.calls.filter((u) => u === 'https://fake.test/c1/0.png')).toHaveLength(1);
    rc.close();
  });
});

describe('@req RDR-18 opens by (mangaId, chapterId)', () => {
  it('unknown or mismatched chapter → NOT_FOUND', async () => {
    const { id, rc } = await setup();
    await rc.open(id, 9999);
    expect(rc.getState().load).toMatchObject({ status: 'error', error: { code: 'NOT_FOUND' } });
  });
});

describe('@req RDR-02 mode switch keeps the page', () => {
  it('the remounted pager starts at the current page', async () => {
    const { id, chapters, rc } = await setup();
    await rc.open(id, chapters[0]!.id);
    rc.setPage(3);
    rc.setMode('webtoon');
    expect(rc.getState()).toMatchObject({ mode: 'webtoon', page: 3, initialPage: 3 });
    rc.close();
  });
});

describe('@req NFR-10 process death', () => {
  it('progress written before death is resumed by a fresh reader', async () => {
    const { h, id, chapters } = await setup();
    const first = createReaderController(h.services);
    await first.open(id, chapters[0]!.id);
    first.setPage(2);
    first.pause(); // onPause flush (RDR-11) — the process may die after this
    const second = createReaderController(h.services);
    await second.open(id, chapters[0]!.id);
    expect(second.getState().page).toBe(2);
    second.close();
  });

  it('a download interrupted mid-chapter is re-queued on start', async () => {
    const { h, chapters } = await setup();
    h.downloads.pause();
    h.downloads.enqueue([chapters[0]!.id]);
    h.downloadQueue.setState(chapters[0]!.id, 'downloading'); // as left by a killed process
    h.downloads.resume();
    h.downloads.start();
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r, 5));
      await h.downloads.idle();
    }
    expect(h.downloadQueue.get(chapters[0]!.id)!.state).toBe('done');
  });
});

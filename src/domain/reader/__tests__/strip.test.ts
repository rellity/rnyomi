import type { Chapter } from '../../library/types';
import type { ReaderPage } from '../pages';
import { emptyStrip, extendStrip, type Strip } from '../strip';

const ch = (id: number): Chapter => ({
  id, mangaId: 1, url: `/c${id}`, name: `Ch ${id}`, number: id, volume: -1, scanlator: null, uploadDate: 0, sourceOrder: id,
  read: false, bookmark: false, lastPageRead: 0, pageCount: 0, dateFetched: 0, removedAt: 0, downloaded: false, readDurationMs: 0,
});
const pages = (n: number): ReaderPage[] => Array.from({ length: n }, (_, index) => ({ kind: 'local', key: `k${index}`, index }) as ReaderPage);
const [c1, c2, c3, c4] = [ch(1), ch(2), ch(3), ch(4)];
const [p1, p2, p3, p4] = [pages(3), pages(4), pages(5), pages(2)];
const ids = (s: Strip) => s.list.map((x) => x.chapter.id);

describe('@req RDR-15 webtoon chapter strip', () => {
  it('neighbours join each end once their pages load; unchanged input keeps the same strip', () => {
    let s = extendStrip(emptyStrip, 'a', { chapter: c2, pages: p2, prev: c1, prevPages: null, next: c3, nextPages: null });
    expect(ids(s)).toEqual([2]);
    s = extendStrip(s, 'a', { chapter: c2, pages: p2, prev: c1, prevPages: p1, next: c3, nextPages: p3 });
    expect(ids(s)).toEqual([1, 2, 3]);
    expect(extendStrip(s, 'a', { chapter: c2, pages: p2, prev: c1, prevPages: p1, next: c3, nextPages: p3 })).toBe(s);
  });

  it('only grows while reading carries on: a chapter scrolled past stays, the next one joins the end', () => {
    let s = extendStrip(emptyStrip, 'a', { chapter: c2, pages: p2, prev: c1, prevPages: p1, next: c3, nextPages: p3 });
    s = extendStrip(s, 'a', { chapter: c3, pages: p3, prev: c2, prevPages: p2, next: c4, nextPages: null });
    expect(ids(s)).toEqual([1, 2, 3]);
    s = extendStrip(s, 'a', { chapter: c3, pages: p3, prev: c2, prevPages: p2, next: c4, nextPages: p4 });
    expect(ids(s)).toEqual([1, 2, 3, 4]);
    // Back up again: still the same strip.
    expect(extendStrip(s, 'a', { chapter: c2, pages: p2, prev: c1, prevPages: p1, next: c3, nextPages: p3 }).list).toBe(s.list);
  });

  it('a new epoch starts afresh; neighbours that no longer lead here are dropped', () => {
    const s = extendStrip(emptyStrip, 'a', { chapter: c2, pages: p2, prev: c1, prevPages: p1, next: c3, nextPages: p3 });
    expect(ids(extendStrip(s, 'b', { chapter: c3, pages: p3, prev: c2, prevPages: null, next: null, nextPages: null }))).toEqual([3]);
    // c3 got skipped (e.g. marked read with "skip read" on): the next chapter is now c4.
    expect(ids(extendStrip(s, 'a', { chapter: c2, pages: p2, prev: c1, prevPages: p1, next: c4, nextPages: null }))).toEqual([1, 2]);
    expect(ids(extendStrip(s, 'a', { chapter: c2, pages: p2, prev: null, prevPages: null, next: c3, nextPages: p3 }))).toEqual([2, 3]);
  });
});

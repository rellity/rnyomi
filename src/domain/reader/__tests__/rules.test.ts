import type { Chapter } from '../../library/types';
import { adjacentChapter, dayGroup, effectiveMode, preloadOrder, resumeTarget, startPage, transitionInfo } from '../rules';

let id = 1;
const ch = (number: number, sourceOrder: number, over: Partial<Chapter> = {}): Chapter => ({
  id: id++, mangaId: 1, url: `/c${id}`, name: `Ch ${number}`, number, volume: -1, scanlator: null, uploadDate: 0, sourceOrder,
  read: false, bookmark: false, lastPageRead: 0, pageCount: 0, dateFetched: 0, removedAt: 0, downloaded: false, readDurationMs: 0, ...over,
});
const opts = { skipRead: false, skipFiltered: true, filter: {} };

describe('@req RDR-01 effective mode', () => {
  it('series override wins; null uses the default', () => {
    expect(effectiveMode('webtoon', 'paged_rtl')).toBe('webtoon');
    expect(effectiveMode(null, 'paged_rtl')).toBe('paged_rtl');
  });
});

describe('@req RDR-19 start page', () => {
  it('unread with progress resumes; read or fresh start at 0', () => {
    expect(startPage({ read: false, lastPageRead: 7 }, 20)).toBe(7);
    expect(startPage({ read: true, lastPageRead: 7 }, 20)).toBe(0);
    expect(startPage({ read: false, lastPageRead: 0 }, 20)).toBe(0);
    expect(startPage({ read: false, lastPageRead: 30 }, 20)).toBe(19);
  });
});

describe('@req RDR-17 adjacent chapter', () => {
  it('follows reading order, skips read when asked, and dedupes by preferring the scanlator', () => {
    const c1 = ch(1, 4, { scanlator: 'A' });
    const c2a = ch(2, 3, { scanlator: 'B' });
    const c2b = ch(2, 2, { scanlator: 'A' });
    const c3 = ch(3, 1, { scanlator: 'A', read: true });
    const c4 = ch(4, 0, { scanlator: 'A' });
    const list = [c4, c3, c2b, c2a, c1];
    expect(adjacentChapter(list, c1.id, 1, opts)!.id).toBe(c2b.id);
    expect(adjacentChapter(list, c2b.id, 1, opts)!.id).toBe(c3.id);
    expect(adjacentChapter(list, c2a.id, 1, { ...opts, skipRead: true })!.id).toBe(c4.id);
    expect(adjacentChapter(list, c3.id, -1, opts)!.id).toBe(c2b.id);
    expect(adjacentChapter(list, c4.id, 1, opts)).toBeNull();
    expect(adjacentChapter(list, c1.id, -1, opts)).toBeNull();
  });

  it('skip-filtered honours the series filter', () => {
    const a = ch(1, 2);
    const b = ch(2, 1, { bookmark: false });
    const c = ch(3, 0, { bookmark: true });
    const f = { skipRead: false, skipFiltered: true, filter: { bookmarked: 'include' as const } };
    expect(adjacentChapter([c, b, a], a.id, 1, f)!.id).toBe(c.id);
    expect(adjacentChapter([c, b, a], a.id, 1, { ...f, skipFiltered: false })!.id).toBe(b.id);
  });
});

describe('@req RDR-14 transition info', () => {
  it('reports gaps only when both numbers are known and jump by more than 1', () => {
    expect(transitionInfo(ch(3, 1), ch(6, 0), 1).gap).toBe(2);
    expect(transitionInfo(ch(3, 1), ch(4, 0), 1).gap).toBe(0);
    expect(transitionInfo(ch(3, 1), ch(-1, 0), 1).gap).toBe(0);
    expect(transitionInfo(ch(6, 0), ch(3, 1), -1).gap).toBe(2);
    expect(transitionInfo(ch(3, 1), null, 1)).toMatchObject({ to: null, gap: 0 });
  });
});

describe('@req RDR-08 preload order', () => {
  it('current, next N, previous 1', () => {
    expect(preloadOrder(5, 20, 4)).toEqual([5, 6, 7, 8, 9, 4]);
    expect(preloadOrder(18, 20, 4)).toEqual([18, 19, 17]);
    expect(preloadOrder(0, 3, 4)).toEqual([0, 1, 2]);
  });
});

describe('@req HIS-01 day groups across midnight', () => {
  it('today / yesterday / weekday / date', () => {
    const now = new Date(2026, 5, 10, 0, 5).getTime(); // 00:05
    expect(dayGroup(new Date(2026, 5, 10, 0, 1).getTime(), now)).toEqual({ kind: 'today' });
    expect(dayGroup(new Date(2026, 5, 9, 23, 59).getTime(), now)).toEqual({ kind: 'yesterday' });
    expect(dayGroup(new Date(2026, 5, 6, 12).getTime(), now)).toMatchObject({ kind: 'weekday' });
    expect(dayGroup(new Date(2026, 4, 1).getTime(), now)).toMatchObject({ kind: 'date' });
  });
});

describe('@req HIS-02 resume target', () => {
  it('unread → same chapter; read → next; last read → null', () => {
    const a = ch(1, 2, { read: true });
    const b = ch(2, 1);
    const c = ch(3, 0, { read: true });
    const list = [c, b, a];
    expect(resumeTarget(list, b.id, opts)!.id).toBe(b.id);
    expect(resumeTarget(list, a.id, opts)!.id).toBe(b.id);
    expect(resumeTarget(list, c.id, opts)).toBeNull();
  });
});

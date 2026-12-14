import type { Chapter } from '../../library/types';
import { nextUnread } from '../automation';

let id = 1;
const ch = (number: number, o: Partial<Chapter> = {}): Chapter => ({
  id: id++, mangaId: 1, url: `/${number}`, name: `${number}`, number, volume: -1, scanlator: null, uploadDate: 0, sourceOrder: 100 - number,
  read: false, bookmark: false, lastPageRead: 0, pageCount: 0, dateFetched: 0, removedAt: 0, downloaded: false, readDurationMs: 0, ...o,
});

describe('next N unread (auto download, download ahead)', () => {
  it('skips read and downloaded chapters, starting after the given one', () => {
    const list = [ch(1, { read: true }), ch(2), ch(3, { downloaded: true }), ch(4), ch(5)];
    expect(nextUnread(list, 2).map((c) => c.number)).toEqual([2, 4]);
    expect(nextUnread(list, 5, list[1]!.id).map((c) => c.number)).toEqual([4, 5]);
    expect(nextUnread(list, 2, 999)).toEqual([]);
  });
});

describe('queue drag-to-reorder', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { moveWithinSeries } = require('../automation') as typeof import('../automation');
  const q = [
    { chapterId: 1, mangaId: 10 },
    { chapterId: 2, mangaId: 20 },
    { chapterId: 3, mangaId: 10 },
    { chapterId: 4, mangaId: 10 },
  ];
  it('moves within the series group, keeping other series in place', () => {
    expect(moveWithinSeries(q, 1, 2)).toEqual([2, 3, 4, 1]);
    expect(moveWithinSeries(q, 4, -1)).toEqual([1, 2, 4, 3]);
    expect(moveWithinSeries(q, 4, -9)).toEqual([4, 1, 2, 3]);
    expect(moveWithinSeries(q, 2, 1)).toEqual([1, 2, 3, 4]);
    expect(moveWithinSeries(q, 9, 1)).toEqual([1, 2, 3, 4]);
  });
});

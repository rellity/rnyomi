import type { Chapter } from '../../library/types';
import { nextUnread } from '../automation';

let id = 1;
const ch = (number: number, o: Partial<Chapter> = {}): Chapter => ({
  id: id++, mangaId: 1, url: `/${number}`, name: `${number}`, number, volume: -1, scanlator: null, uploadDate: 0, sourceOrder: 100 - number,
  read: false, bookmark: false, lastPageRead: 0, pageCount: 0, dateFetched: 0, removedAt: 0, downloaded: false, ...o,
});

describe('next N unread (auto download, download ahead)', () => {
  it('skips read and downloaded chapters, starting after the given one', () => {
    const list = [ch(1, { read: true }), ch(2), ch(3, { downloaded: true }), ch(4), ch(5)];
    expect(nextUnread(list, 2).map((c) => c.number)).toEqual([2, 4]);
    expect(nextUnread(list, 5, list[1]!.id).map((c) => c.number)).toEqual([4, 5]);
    expect(nextUnread(list, 2, 999)).toEqual([]);
  });
});

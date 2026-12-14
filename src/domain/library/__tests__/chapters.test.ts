import { displayChapters, parseChapterNumber, previousInReadingOrder, readingOrder, resumeState } from '../chapters';
import type { Chapter } from '../types';

let nextId = 1;
function ch(over: Partial<Chapter>): Chapter {
  return {
    id: nextId++, mangaId: 1, url: `/c${nextId}`, name: 'c', number: -1, volume: -1, scanlator: null, uploadDate: 0,
    sourceOrder: 0, read: false, bookmark: false, lastPageRead: 0, pageCount: 0, dateFetched: 0, removedAt: 0, downloaded: false, readDurationMs: 0,
    ...over,
  };
}

/** Plugin list newest-first: chapter 3 has sourceOrder 0. */
const three = () => [ch({ number: 3, sourceOrder: 0 }), ch({ number: 2, sourceOrder: 1 }), ch({ number: 1, sourceOrder: 2 })];

describe('chapter number fallback (DAT-06 step 2)', () => {
  it.each([
    ['Chapter 12', 12],
    ['Ch. 4.5 - The end', 4.5],
    ['Vol. 2 Ch. 7', 7],
    ['Episode 3', 3],
    ['#15', 15],
    ['20', 20],
    ['Prologue', -1],
    ['Volume 3', -1],
  ])('%s → %d', (name, n) => expect(parseChapterNumber(name)).toBe(n));
});

describe('@req DET-05 reading order and resume', () => {
  it('orders by number ascending with reversed source order as the tiebreak', () => {
    const list = [
      ch({ name: 'extra', number: -1, sourceOrder: 0 }),
      ...three().map((c) => ({ ...c, sourceOrder: c.sourceOrder + 1 })),
    ];
    expect(readingOrder(list).map((c) => c.number)).toEqual([1, 2, 3, -1]);
  });

  it('excludes removed chapters unless downloaded', () => {
    const list = [...three(), ch({ number: 0, sourceOrder: 3, removedAt: 5 }), ch({ number: 0.5, sourceOrder: 4, removedAt: 5, downloaded: true })];
    expect(readingOrder(list).map((c) => c.number)).toEqual([0.5, 1, 2, 3]);
  });

  it('Start / Resume / Read again', () => {
    const fresh = three();
    expect(resumeState(fresh)).toMatchObject({ kind: 'start', chapter: { number: 1 } });

    const someRead = three();
    someRead[2]!.read = true; // ch 1
    expect(resumeState(someRead)).toMatchObject({ kind: 'resume', chapter: { number: 2 } });

    const midway = three();
    midway[1]!.lastPageRead = 4; // ch 2 in progress, ch 1 unread
    expect(resumeState(midway)).toMatchObject({ kind: 'resume', chapter: { number: 2 } });

    const allRead = three().map((c) => ({ ...c, read: true }));
    expect(resumeState(allRead)).toMatchObject({ kind: 'again', chapter: { number: 1 } });
    expect(resumeState([])).toEqual({ kind: 'none' });
  });
});

describe('@req DET-02 mark previous as read uses reading order', () => {
  it('ignores display sort', () => {
    const list = three();
    const ch3 = list[0]!;
    expect(previousInReadingOrder(list, ch3.id).map((c) => c.number)).toEqual([1, 2]);
    expect(previousInReadingOrder(list, list[2]!.id)).toEqual([]);
  });
});

describe('@req DET-01 display sort and filter', () => {
  it('source order, number and date with direction; filters are tri-state', () => {
    const list = three();
    list[1]!.read = true;
    list[0]!.uploadDate = 300;
    list[1]!.uploadDate = 200;
    list[2]!.uploadDate = 100;
    expect(displayChapters(list, { by: 'source', desc: false }, {}).map((c) => c.number)).toEqual([3, 2, 1]);
    expect(displayChapters(list, { by: 'number', desc: false }, {}).map((c) => c.number)).toEqual([1, 2, 3]);
    expect(displayChapters(list, { by: 'date', desc: true }, {}).map((c) => c.number)).toEqual([3, 2, 1]);
    expect(displayChapters(list, { by: 'source', desc: false }, { unread: 'include' }).map((c) => c.number)).toEqual([3, 1]);
    expect(displayChapters(list, { by: 'source', desc: false }, { unread: 'exclude' }).map((c) => c.number)).toEqual([2]);
  });
});

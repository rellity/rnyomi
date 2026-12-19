/**
 * RDR-15 webtoon: the chapters read as one continuous strip. While the list stays mounted the strip only
 * grows: neighbours are added at either end as their pages load, and a chapter scrolled past stays in it.
 * Nothing is taken from the top, so what's on screen keeps its place (the list anchors on its first item).
 */
import type { Chapter } from '../library/types';
import type { ReaderPage } from './pages';

export interface StripSegment {
  chapter: Chapter;
  pages: ReaderPage[];
}

export interface Strip {
  /** A new epoch (the chapter was loaded afresh, or the list remounted) starts a new strip. */
  epoch: string;
  list: StripSegment[];
}

export interface StripInput {
  chapter: Chapter;
  pages: ReaderPage[];
  prev: Chapter | null;
  prevPages: ReaderPage[] | null;
  next: Chapter | null;
  nextPages: ReaderPage[] | null;
}

export const emptyStrip: Strip = { epoch: '', list: [] };

/** The strip after the reader moved or loaded more; the same object when nothing changed. */
export function extendStrip(strip: Strip, epoch: string, s: StripInput): Strip {
  let list = strip.epoch === epoch ? strip.list : [];
  let at = list.findIndex((x) => x.chapter.id === s.chapter.id);
  if (at < 0) {
    list = [{ chapter: s.chapter, pages: s.pages }];
    at = 0;
  } else if (list[at]!.pages !== s.pages || list[at]!.chapter !== s.chapter) {
    list = list.map((x, i) => (i === at ? { chapter: s.chapter, pages: s.pages } : x));
  }
  const before = list[at - 1];
  if (s.prev && s.prevPages?.length) {
    if (before?.chapter.id !== s.prev.id) {
      list = [{ chapter: s.prev, pages: s.prevPages }, ...list.slice(at)];
      at = 1;
    }
  } else if (before && before.chapter.id !== s.prev?.id) {
    // The chapters around changed (a filter or skip setting): what lies before no longer leads here.
    list = list.slice(at);
    at = 0;
  }
  const after = list[at + 1];
  if (s.next && s.nextPages?.length) {
    if (after?.chapter.id !== s.next.id) list = [...list.slice(0, at + 1), { chapter: s.next, pages: s.nextPages }];
  } else if (after && after.chapter.id !== s.next?.id) {
    list = list.slice(0, at + 1);
  }
  return strip.epoch === epoch && list === strip.list ? strip : { epoch, list };
}

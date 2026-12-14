/** Page lists and page images for the reader (RDR-07, RDR-09). */
import { SourceError, toSourceError } from '../sources/errors';
import type { SourceGateway } from '../sources/SourceGateway';
import type { PageInfo } from '../sources/types';
import type { Chapter, Series } from '../library/types';

/** What the page view renders. `tiles` means the image is a scrambled grid (spec 04 §4.6). */
export interface PageImage {
  uri: string;
  method?: string;
  body?: string;
  headers?: Record<string, string>;
  tiles?: { cols: number; rows: number; order: number[] };
}

/** Turns a source page into something displayable (data layer: fetch, decrypt). */
export interface PageImageLoader {
  load(sourceId: string, page: PageInfo, signal?: AbortSignal): Promise<PageImage>;
}

/** Downloaded chapters (DAT-05); implemented by downloads in M4. */
export interface LocalChapterPages {
  /** Page images when the chapter is fully downloaded, otherwise null. */
  pages(series: Series, chapter: Chapter): Promise<PageImage[] | null>;
}

export type ReaderPage = { index: number } & ({ kind: 'local'; image: PageImage } | { kind: 'remote'; info: PageInfo });

export interface ChapterLoaderOptions {
  sources: SourceGateway;
  images: PageImageLoader;
  local?: LocalChapterPages;
}

export class ChapterLoader {
  constructor(private readonly o: ChapterLoaderOptions) {}

  /** RDR-07: download first; otherwise the source. A downloaded chapter needs no network. */
  async pages(series: Series, chapter: Chapter, signal?: AbortSignal): Promise<ReaderPage[]> {
    if (chapter.downloaded && this.o.local) {
      const local = await this.o.local.pages(series, chapter);
      if (local) return local.map((image, index) => ({ index, kind: 'local', image }));
    }
    try {
      const list = await this.o.sources.get(series.sourceId).getPages({ url: chapter.url }, { signal });
      if (!list.length) throw new SourceError('PARSE', 'no pages');
      return [...list].sort((a, b) => a.index - b.index).map((info, index) => ({ index, kind: 'remote', info }));
    } catch (e) {
      throw toSourceError(e);
    }
  }

  async image(sourceId: string, page: ReaderPage, signal?: AbortSignal): Promise<PageImage> {
    if (page.kind === 'local') return page.image;
    try {
      return await this.o.images.load(sourceId, page.info, signal);
    } catch (e) {
      throw toSourceError(e);
    }
  }
}

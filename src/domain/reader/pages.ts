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
  /** RDR-10: a GIF or WebP with several frames; it plays, so still-image tools leave it alone. */
  animated?: boolean;
}

/** Turns a source page into something displayable (data layer: fetch, decrypt). */
export interface PageImageLoader {
  load(sourceId: string, page: PageInfo, signal?: AbortSignal, onProgress?: (fraction: number) => void): Promise<PageImage>;
}

/** Live download progress (0..1) of reader pages; null when unknown. */
export interface PageProgress {
  get(page: ReaderPage): number | null;
  subscribe(listener: () => void): () => void;
}

/** Downloaded chapters (DAT-05), implemented by the downloader. */
export interface LocalChapterPages {
  /** Pages when the chapter is fully downloaded, otherwise null. Each loads lazily. */
  pages(series: Series, chapter: Chapter): Promise<{ key: string; load: () => Promise<PageImage> }[] | null>;
}

export type ReaderPage = { index: number } & ({ kind: 'local'; key: string; load: () => Promise<PageImage> } | { kind: 'remote'; info: PageInfo });

export interface ChapterLoaderOptions {
  sources: SourceGateway;
  images: PageImageLoader;
  local?: LocalChapterPages;
  /** Local-source chapters read pages from the folder or archive (LOC-05). */
  localSource?: { storedPages(chapterUrl: string): Promise<{ key: string; load: () => Promise<PageImage> }[]> };
}

export class ChapterLoader {
  constructor(private readonly o: ChapterLoaderOptions) {}

  /** RDR-07: download first; otherwise the source. A downloaded chapter needs no network. */
  async pages(series: Series, chapter: Chapter, signal?: AbortSignal): Promise<ReaderPage[]> {
    if (chapter.downloaded && this.o.local) {
      const local = await this.o.local.pages(series, chapter);
      if (local) return local.map((p, index) => ({ index, kind: 'local', key: p.key, load: p.load }));
    }
    if (series.sourceId === 'local' && this.o.localSource) {
      try {
        const stored = await this.o.localSource.storedPages(chapter.url);
        return stored.map((p, index) => ({ index, kind: 'local', key: p.key, load: p.load }));
      } catch (e) {
        throw toSourceError(e);
      }
    }
    try {
      const list = await this.o.sources.get(series.sourceId).getPages({ url: chapter.url }, { signal });
      if (!list.length) throw new SourceError('PARSE', 'no pages');
      return [...list].sort((a, b) => a.index - b.index).map((info, index) => ({ index, kind: 'remote', info }));
    } catch (e) {
      throw toSourceError(e);
    }
  }

  async image(sourceId: string, page: ReaderPage, signal?: AbortSignal, onProgress?: (fraction: number) => void): Promise<PageImage> {
    if (page.kind === 'local') return page.load();
    try {
      return await this.o.images.load(sourceId, page.info, signal, onProgress);
    } catch (e) {
      throw toSourceError(e);
    }
  }
}

/** Native-backed page operations used by the reader's display options. Each may be unavailable (null). */
export interface PageTools {
  /** Size, crop fractions and edge colour (crop borders, automatic background). */
  analyze(img: PageImage): Promise<{ width: number; height: number; crop: { left: number; top: number; right: number; bottom: number }; background: string } | null>;
  /** ARC-04: region-decoded slices of a very large page. */
  slices(img: PageImage): Promise<{ uri: string; width: number; height: number }[] | null>;
  /** Shares the page image (descrambled) through the system share sheet. */
  share(img: PageImage, name: string): Promise<boolean>;
}

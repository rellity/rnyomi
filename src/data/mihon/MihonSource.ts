/**
 * A Mihon extension source behind rnyomi's Source contract (MHN-03). Calls go to the
 * native extension host; images are fetched there with the source's own client and
 * handed over as file:// URIs.
 */
import { SourceError, isPluginErrorCode } from '../../domain/sources/errors';
import type {
  CallOptions,
  ChapterInfo,
  Filter,
  FilterValue,
  HttpRequestSpec,
  MangaDetails,
  MangaKey,
  MangaRef,
  PagedResult,
  PageInfo,
  PublicationStatus,
  ResolvedPage,
  SourceInfo,
  SortValue,
  Source,
  TriStateValue,
  UrlMatch,
} from '../../domain/sources/types';
import type { NativeChapter, NativeFilter, NativeFilterState, NativeManga, RnyomiMihonModule } from './MihonNative';

/** Source ids are `mihon:<pkg>/<native id>`; the native host only needs the last part. */
export const nativeIdOf = (sourceId: string) => sourceId.slice(sourceId.lastIndexOf('/') + 1);

const PAGE_PREFIX = 'mihon:';

/** Mihon SManga status constants → rnyomi statuses. */
const STATUS: Record<number, PublicationStatus> = {
  0: 'unknown',
  1: 'ongoing',
  2: 'completed',
  3: 'licensed',
  4: 'completed',
  5: 'cancelled',
  6: 'hiatus',
  7: 'cancelled',
  8: 'unknown',
};

const TRI: TriStateValue[] = ['ignore', 'include', 'exclude'];

/** Maps native failures (CodedException codes) onto SourceError. */
export function toMihonError(e: unknown): SourceError {
  if (e instanceof SourceError) return e;
  const code = (e as { code?: unknown } | null)?.code;
  const message = e instanceof Error ? e.message : String(e);
  if (isPluginErrorCode(code)) return new SourceError(code, message);
  return new SourceError('PLUGIN_ERROR', message);
}

export function mapManga(m: NativeManga): MangaRef {
  return { url: m.url, title: m.title, ...(m.thumbnailUrl ? { coverUrl: m.thumbnailUrl } : {}) };
}

export function mapDetails(m: NativeManga): MangaDetails {
  const d: MangaDetails = {};
  if (m.title) d.title = m.title;
  if (m.author) d.author = m.author;
  if (m.artist) d.artist = m.artist;
  if (m.description) d.description = m.description;
  if (m.genres?.length) d.genres = m.genres;
  if (m.status !== undefined) d.status = STATUS[m.status] ?? 'unknown';
  if (m.thumbnailUrl) d.coverUrl = m.thumbnailUrl;
  return d;
}

export function mapChapter(c: NativeChapter): ChapterInfo {
  return {
    url: c.url,
    name: c.name,
    ...(c.number >= 0 ? { number: c.number } : {}),
    ...(c.scanlator ? { scanlator: c.scanlator } : {}),
    ...(c.uploadDate > 0 ? { uploadDate: c.uploadDate } : {}),
  };
}

type Leaf = Exclude<NativeFilter, { type: 'group' | 'header' | 'separator' }>;

/** Mihon filters → rnyomi filters. Groups that hold more than checkboxes/tri-states are flattened. */
export function mapFilters(native: NativeFilter[], types: Map<string, NativeFilter['type']>): Filter[] {
  const leaf = (f: Leaf): Filter => {
    types.set(f.path, f.type);
    switch (f.type) {
      case 'text':
        return { type: 'text', key: f.path, name: f.name };
      case 'checkbox':
        return { type: 'checkbox', key: f.path, name: f.name, default: f.state };
      case 'tristate':
        return { type: 'tristate', key: f.path, name: f.name, default: TRI[f.state] ?? 'ignore' };
      case 'select':
        return { type: 'select', key: f.path, name: f.name, options: f.values.map((label, i) => ({ value: String(i), label })), default: String(f.state) };
      case 'sort':
        return {
          type: 'sort',
          key: f.path,
          name: f.name,
          options: f.values.map((label, i) => ({ value: String(i), label })),
          ...(f.state ? { default: { value: String(f.state.index), ascending: f.state.ascending } } : {}),
        };
    }
  };
  const out: Filter[] = [];
  const walk = (list: NativeFilter[]) => {
    for (const f of list) {
      if (f.type === 'header') out.push({ type: 'header', name: f.name });
      else if (f.type === 'separator') out.push({ type: 'separator' });
      else if (f.type === 'group') {
        const simple = f.children.every((c) => c.type === 'checkbox' || c.type === 'tristate');
        if (simple && f.children.length) {
          types.set(f.path, 'group');
          out.push({ type: 'group', key: f.path, name: f.name, children: f.children.map((c) => leaf(c as Leaf) as Extract<Filter, { type: 'checkbox' | 'tristate' }>) });
        } else {
          out.push({ type: 'header', name: f.name });
          walk(f.children);
        }
      } else out.push(leaf(f));
    }
  };
  walk(native);
  return out;
}

/** rnyomi filter values → native states (MHN-04). */
export function toNativeStates(values: FilterValue[], types: Map<string, NativeFilter['type']>): NativeFilterState[] {
  const out: NativeFilterState[] = [];
  const one = (v: FilterValue) => {
    const t = types.get(v.key);
    if (!t) return;
    if (t === 'group') {
      if (Array.isArray(v.value)) v.value.forEach(one);
      return;
    }
    let value: NativeFilterState['value'];
    if (t === 'select') value = Number(v.value) || 0;
    else if (t === 'tristate') value = Math.max(0, TRI.indexOf(v.value as TriStateValue));
    else if (t === 'sort') {
      const s = v.value as SortValue;
      value = { index: Number(s.value) || 0, ascending: s.ascending };
    } else value = v.value as string | boolean;
    out.push({ path: v.key, value });
  };
  values.forEach(one);
  return out;
}

const packPage = (url: string, imageUrl: string | null | undefined) => `${PAGE_PREFIX}${JSON.stringify([url, imageUrl ?? null])}`;

function unpackPage(pageUrl: string): [string, string | null] {
  if (!pageUrl.startsWith(PAGE_PREFIX)) return [pageUrl, null];
  try {
    const v = JSON.parse(pageUrl.slice(PAGE_PREFIX.length)) as [string, string | null];
    return [String(v[0] ?? ''), v[1] ?? null];
  } catch {
    return [pageUrl, null];
  }
}

/**
 * Routes the native `onImageProgress` events to the call that asked for them. One
 * subscription per native module, opened while any download wants progress.
 */
class ProgressHub {
  private next = 0;
  private readonly waiting = new Map<string, (fraction: number) => void>();
  private sub: { remove(): void } | null = null;

  constructor(private readonly native: RnyomiMihonModule) {}

  open(listener: (fraction: number) => void): { key: string; close(): void } | null {
    if (!this.native.addListener) return null;
    const key = `p${++this.next}`;
    this.waiting.set(key, listener);
    this.sub ??= this.native.addListener('onImageProgress', (e) => this.waiting.get(e.key)?.(e.progress));
    return {
      key,
      close: () => {
        this.waiting.delete(key);
        if (!this.waiting.size) {
          this.sub?.remove();
          this.sub = null;
        }
      },
    };
  }
}

const hubs = new WeakMap<RnyomiMihonModule, ProgressHub>();
const hubFor = (native: RnyomiMihonModule) => {
  let h = hubs.get(native);
  if (!h) hubs.set(native, (h = new ProgressHub(native)));
  return h;
};

export class MihonSource implements Source {
  private readonly nativeId: string;
  private readonly filterTypes = new Map<string, NativeFilter['type']>();
  private filtersLoaded: Promise<Filter[]> | null = null;

  constructor(
    private readonly native: RnyomiMihonModule,
    readonly info: SourceInfo,
  ) {
    this.nativeId = nativeIdOf(info.id);
  }

  private async call<T>(fn: () => Promise<T>, opts?: CallOptions): Promise<T> {
    if (opts?.signal?.aborted) throw new SourceError('CANCELLED');
    try {
      const result = await fn();
      if (opts?.signal?.aborted) throw new SourceError('CANCELLED');
      return result;
    } catch (e) {
      const err = toMihonError(e);
      // PLG-21: Mihon's own solver gave up (an interactive challenge); the site is where to solve it by hand.
      if (err.code === 'CHALLENGE' && !err.url && this.info.baseUrl) throw new SourceError(err.code, err.detail, this.info.baseUrl);
      throw err;
    }
  }

  private async paged(p: Promise<{ mangas: NativeManga[]; hasNextPage: boolean }>, opts?: CallOptions): Promise<PagedResult<MangaRef>> {
    const r = await this.call(() => p, opts);
    return { items: r.mangas.filter((m) => m.url).map(mapManga), hasNextPage: r.hasNextPage };
  }

  getPopular(page: number, opts?: CallOptions) {
    return this.paged(this.native.popular(this.nativeId, page), opts);
  }

  getLatest(page: number, opts?: CallOptions) {
    if (!this.info.supportsLatest) return Promise.reject(new SourceError('UNSUPPORTED', 'getLatest'));
    return this.paged(this.native.latest(this.nativeId, page), opts);
  }

  async search(query: string, page: number, filters: FilterValue[], opts?: CallOptions) {
    if (filters.length && this.filterTypes.size === 0) await this.getFilters(opts).catch(() => []);
    return this.paged(this.native.search(this.nativeId, query, page, toNativeStates(filters, this.filterTypes)), opts);
  }

  getFilters(opts?: CallOptions): Promise<Filter[]> {
    this.filtersLoaded ??= this.call(() => this.native.filters(this.nativeId), opts).then(
      (f) => mapFilters(f, this.filterTypes),
      (e: unknown) => {
        this.filtersLoaded = null;
        throw e;
      },
    );
    return this.filtersLoaded;
  }

  async getMangaDetails(manga: MangaKey & { title?: string }, opts?: CallOptions): Promise<MangaDetails> {
    return mapDetails(await this.call(() => this.native.details(this.nativeId, { url: manga.url, title: manga.title ?? '' }), opts));
  }

  async getChapters(manga: MangaKey & { title?: string }, opts?: CallOptions): Promise<ChapterInfo[]> {
    const list = await this.call(() => this.native.chapters(this.nativeId, { url: manga.url, title: manga.title ?? '' }), opts);
    return list.filter((c) => c.url).map(mapChapter);
  }

  async getPages(chapter: { url: string; name?: string }, opts?: CallOptions): Promise<PageInfo[]> {
    const pages = await this.call(() => this.native.pages(this.nativeId, { url: chapter.url, name: chapter.name ?? '' }), opts);
    return pages.map((p, index) => ({ index, pageUrl: packPage(p.url, p.imageUrl) }));
  }

  async resolvePage(page: PageInfo, opts?: CallOptions): Promise<ResolvedPage> {
    const [url, imageUrl] = page.pageUrl ? unpackPage(page.pageUrl) : ['', page.imageUrl ?? null];
    const progress = opts?.onProgress ? hubFor(this.native).open(opts.onProgress) : null;
    try {
      return { imageUrl: await this.call(() => this.native.image(this.nativeId, url, imageUrl, page.index, progress?.key ?? null), opts) };
    } finally {
      progress?.close();
    }
  }

  async getImageRequest(page: ResolvedPage, opts?: CallOptions): Promise<HttpRequestSpec> {
    if (page.imageUrl.startsWith('file://')) return { url: page.imageUrl };
    return { url: await this.call(() => this.native.cover(this.nativeId, page.imageUrl), opts) };
  }

  async resolveUrl(): Promise<UrlMatch | null> {
    return null;
  }

  getWebUrl(manga: MangaKey, opts?: CallOptions): Promise<string | null> {
    return this.call(() => this.native.webUrl(this.nativeId, manga.url), opts);
  }
}

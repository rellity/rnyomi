/** Scriptable in-memory Source and SourceGateway for feature and domain tests (ARC-02). */
import { SourceError } from '../errors';
import type { SourceEntry, SourceGateway } from '../SourceGateway';
import type {
  ChapterInfo,
  Filter,
  HttpRequestSpec,
  MangaDetails,
  MangaRef,
  PagedResult,
  PageInfo,
  Source,
  SourceInfo,
} from '../types';

export interface FakeSeries {
  ref: MangaRef;
  details?: MangaDetails;
  chapters?: ChapterInfo[];
  genres?: string[];
}

export class FakeSource implements Source {
  readonly info: SourceInfo;
  series: FakeSeries[] = [];
  pageSize = 20;
  filters: Filter[] = [];
  /** Errors to throw from the next call of a method. */
  failNext: Partial<Record<keyof Source, SourceError>> = {};
  /** Gate every call on this promise when set (for loading states / cancellation). */
  gate: Promise<void> | null = null;
  calls: { method: string; args: unknown[] }[] = [];

  constructor(info: Partial<SourceInfo> & { id: string }) {
    this.info = { name: info.id, lang: 'en', baseUrl: 'https://fake.test', supportsLatest: true, pluginId: 'fake', nsfw: false, ...info };
  }

  private async step(method: keyof Source, args: unknown[], signal?: AbortSignal): Promise<void> {
    this.calls.push({ method, args });
    if (this.gate) await this.gate;
    if (signal?.aborted) throw new SourceError('CANCELLED');
    const e = this.failNext[method];
    if (e) {
      delete this.failNext[method];
      throw e;
    }
  }

  private page(list: FakeSeries[], page: number): PagedResult<MangaRef> {
    const items = list.slice((page - 1) * this.pageSize, page * this.pageSize).map((s) => s.ref);
    return { items, hasNextPage: page * this.pageSize < list.length };
  }

  private find(url: string): FakeSeries {
    const s = this.series.find((x) => x.ref.url === url);
    if (!s) throw new SourceError('NOT_FOUND');
    return s;
  }

  async getPopular(page: number, o?: { signal?: AbortSignal }) {
    await this.step('getPopular', [page], o?.signal);
    return this.page(this.series, page);
  }
  async getLatest(page: number, o?: { signal?: AbortSignal }) {
    await this.step('getLatest', [page], o?.signal);
    return this.page([...this.series].reverse(), page);
  }
  async search(query: string, page: number, filters: unknown[], o?: { signal?: AbortSignal }) {
    await this.step('search', [query, page, filters], o?.signal);
    const q = query.toLowerCase();
    return this.page(this.series.filter((s) => s.ref.title.toLowerCase().includes(q)), page);
  }
  async getFilters() {
    await this.step('getFilters', []);
    return this.filters;
  }
  async getMangaDetails(m: { url: string }, o?: { signal?: AbortSignal }) {
    await this.step('getMangaDetails', [m], o?.signal);
    const s = this.find(m.url);
    return s.details ?? { title: s.ref.title, genres: s.genres ?? [] };
  }
  async getChapters(m: { url: string }, o?: { signal?: AbortSignal }) {
    await this.step('getChapters', [m], o?.signal);
    return this.find(m.url).chapters ?? [];
  }
  /** Pages in every chapter. */
  pageCount = 5;

  async getPages(c: { url: string }, o?: { signal?: AbortSignal }): Promise<PageInfo[]> {
    await this.step('getPages', [c], o?.signal);
    return Array.from({ length: this.pageCount }, (_, index) => ({ index, imageUrl: `https://fake.test${c.url}/${index}.png` }));
  }
  async resolvePage(p: PageInfo) {
    return { imageUrl: p.imageUrl! };
  }
  async getImageRequest(p: { imageUrl: string }): Promise<HttpRequestSpec> {
    return { url: p.imageUrl };
  }
  async resolveUrl(url: string) {
    await this.step('resolveUrl', [url]);
    const path = url.replace(this.info.baseUrl ?? '', '');
    return this.series.some((s) => s.ref.url === path) ? { type: 'manga' as const, manga: { url: path } } : null;
  }
  async getWebUrl(m: { url: string }) {
    return `${this.info.baseUrl}${m.url}`;
  }
}

export class FakeSourceGateway implements SourceGateway {
  entries = new Map<string, { source: Source; entry: SourceEntry }>();
  private listeners = new Set<() => void>();

  add<T extends Source>(source: T, over: Partial<SourceEntry> = {}): T {
    this.entries.set(source.info.id, {
      source,
      entry: { ...source.info, pinned: false, lastUsedAt: 0, available: true, ...over },
    });
    this.listeners.forEach((l) => l());
    return source;
  }
  list() {
    return [...this.entries.values()].map((e) => e.entry);
  }
  info(id: string) {
    return this.entries.get(id)?.entry ?? null;
  }
  get(id: string) {
    const e = this.entries.get(id);
    if (!e?.entry.available) throw new SourceError('SOURCE_MISSING', id);
    return e.source;
  }
  setPinned(id: string, pinned: boolean) {
    const e = this.entries.get(id);
    if (e) e.entry = { ...e.entry, pinned };
    this.listeners.forEach((l) => l());
  }
  markUsed(id: string) {
    const e = this.entries.get(id);
    if (e) e.entry = { ...e.entry, lastUsedAt: Date.now() };
  }
  subscribe(l: () => void) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

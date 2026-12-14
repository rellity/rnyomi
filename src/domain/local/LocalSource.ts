/**
 * The local source (docs/spec/05-features/local-source.md): series are
 * directories under the scan roots; chapters are archives or image folders.
 */
import { parseChapterNumber } from '../library/chapters';
import { chapterImages, isArchive, type StoredPage } from '../files/chapterImages';
import { joinPath, type FileEntry, type FileSystem } from '../files/FileSystem';
import { readZipEntries, readZipEntry } from '../files/zip';
import { parseComicInfo, type ComicInfo } from '../downloads/comicInfo';
import { isImageName, naturalCompare } from '../downloads/paths';
import { SourceError } from '../sources/errors';
import type {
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
  Source,
  SourceInfo,
  SortValue,
} from '../sources/types';

export const LOCAL_SOURCE_ID = 'local';
const PAGE_SIZE = 50;
const UNSUPPORTED = /\.(cbr|rar|cb7|7z|pdf)$/i;
const STATUSES: PublicationStatus[] = ['ongoing', 'completed', 'hiatus', 'cancelled', 'unknown'];

interface ScannedSeries {
  url: string;
  dir: string;
  name: string;
  modifiedAt: number;
}

export interface ScanReport {
  series: number;
  unsupported: string[];
}

export class LocalSource implements Source {
  readonly info: SourceInfo = { id: LOCAL_SOURCE_ID, name: 'Local files', lang: 'multi', baseUrl: null, supportsLatest: true, pluginId: null, nsfw: false };
  private cache: { at: number; series: ScannedSeries[] } | null = null;
  lastReport: ScanReport = { series: 0, unsupported: [] };

  /** `roots()[0]` is `<root>/rnyomi/local`; the rest are user-added folders. */
  constructor(
    private readonly fs: FileSystem,
    private readonly roots: () => string[],
  ) {}

  // ---- scanning (LOC-01/04) -------------------------------------------------------

  /** Lists series directories. Cached until `rescan()` (pull-to-refresh). */
  async scan(): Promise<ScannedSeries[]> {
    if (this.cache) return this.cache.series;
    const out: ScannedSeries[] = [];
    const roots = this.roots();
    for (let i = 0; i < roots.length; i++) {
      await this.fs.mkdirp(roots[0]!).catch(() => {});
      for (const d of await this.fs.list(roots[i]!)) {
        if (!d.isDirectory || d.name.startsWith('.')) continue;
        out.push({ url: `${i}:${d.name}`, dir: d.path, name: d.name, modifiedAt: d.modifiedAt });
      }
    }
    this.cache = { at: Date.now(), series: out };
    this.lastReport = { series: out.length, unsupported: this.lastReport.unsupported };
    return out;
  }

  rescan(): void {
    this.cache = null;
  }

  private dirFor(url: string): string {
    const m = /^(\d+):(.+)$/.exec(url);
    const root = m ? this.roots()[Number(m[1])] : undefined;
    if (!m || !root || m[2]!.includes('/') || m[2] === '..') throw new SourceError('NOT_FOUND', url);
    return joinPath(root, m[2]!);
  }

  private async chapterEntries(dir: string): Promise<FileEntry[]> {
    const out: FileEntry[] = [];
    for (const e of await this.fs.list(dir)) {
      if (e.name.startsWith('.')) continue;
      if (e.isDirectory) {
        const imgs = (await this.fs.list(e.path)).some((f) => !f.isDirectory && isImageName(f.name));
        if (imgs) out.push(e);
      } else if (isArchive(e.name)) {
        out.push(e);
      } else if (UNSUPPORTED.test(e.name)) {
        if (!this.lastReport.unsupported.includes(e.path)) this.lastReport.unsupported.push(e.path);
      }
    }
    return out.sort((a, b) => naturalCompare(a.name, b.name));
  }

  private async cover(dir: string, chapters: FileEntry[]): Promise<string | undefined> {
    const files = await this.fs.list(dir);
    const c = files.find((f) => !f.isDirectory && /^cover\.[a-z]+$/i.test(f.name) && isImageName(f.name));
    if (c) return this.fs.uri(c.path);
    const firstFolder = chapters.find((e) => e.isDirectory);
    if (firstFolder) {
      const first = (await chapterImages(this.fs, firstFolder.path))[0];
      if (first) return (await first.load()).uri;
    }
    return undefined;
  }

  private async archiveComicInfo(path: string): Promise<ComicInfo | null> {
    try {
      const stat = await this.fs.stat(path);
      if (!stat) return null;
      const read = (o: number, l: number) => this.fs.readRange(path, o, l);
      const e = (await readZipEntries(read, stat.size)).find((x) => x.name.toLowerCase() === 'comicinfo.xml');
      return e ? parseComicInfo(new TextDecoder().decode(await readZipEntry(read, e))) : null;
    } catch {
      return null;
    }
  }

  // ---- catalogue ----------------------------------------------------------------------

  private async refOf(s: ScannedSeries): Promise<MangaRef> {
    const d = await this.metadata(s.dir, s.name).catch(() => ({ title: s.name }) as MangaDetails);
    const chapters = await this.chapterEntries(s.dir);
    const coverUrl = await this.cover(s.dir, chapters).catch(() => undefined);
    return { url: s.url, title: d.title ?? s.name, ...(coverUrl ? { coverUrl } : {}) };
  }

  private async page(list: ScannedSeries[], page: number): Promise<PagedResult<MangaRef>> {
    const slice = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    return { items: await Promise.all(slice.map((s) => this.refOf(s))), hasNextPage: page * PAGE_SIZE < list.length };
  }

  /** Scan roots, for the empty state ("put files in …"). */
  rootPaths(): string[] {
    return this.roots();
  }

  async getPopular(page: number) {
    if (page === 1) this.rescan(); // LOC-04: opening the catalogue rescans
    return this.page([...(await this.scan())].sort((a, b) => naturalCompare(a.name, b.name)), page);
  }

  async getLatest(page: number) {
    if (page === 1) this.rescan();
    return this.page([...(await this.scan())].sort((a, b) => b.modifiedAt - a.modifiedAt), page);
  }

  async search(query: string, page: number, filters: FilterValue[]) {
    if (page === 1) this.rescan();
    const q = query.trim().toLowerCase();
    const sort = filters.find((f) => f.key === 'sort')?.value as SortValue | undefined;
    let list = (await this.scan()).filter((s) => s.name.toLowerCase().includes(q));
    list = sort?.value === 'date' ? list.sort((a, b) => a.modifiedAt - b.modifiedAt) : list.sort((a, b) => naturalCompare(a.name, b.name));
    if (sort && !sort.ascending) list.reverse();
    return this.page(list, page);
  }

  async getFilters(): Promise<Filter[]> {
    return [
      {
        type: 'sort',
        key: 'sort',
        name: 'Sort by',
        options: [
          { value: 'title', label: 'Title' },
          { value: 'date', label: 'Date modified' },
        ],
        default: { value: 'title', ascending: true },
      },
    ];
  }

  // ---- metadata (precedence: details.json → ComicInfo → first chapter ComicInfo → dir name) ----

  private async metadata(dir: string, name: string): Promise<MangaDetails> {
    const out: MangaDetails = { title: name };
    const chapters = await this.chapterEntries(dir);
    const firstArchive = chapters.find((c) => !c.isDirectory);
    const layers: ComicInfo[] = [];
    if (firstArchive) {
      const ci = await this.archiveComicInfo(firstArchive.path);
      if (ci) layers.push(ci);
    }
    const seriesCi = joinPath(dir, 'ComicInfo.xml');
    if (await this.fs.exists(seriesCi)) layers.push(parseComicInfo(await this.fs.readText(seriesCi)));
    for (const ci of layers) {
      if (ci.series) out.title = ci.series;
      if (ci.writer) out.author = ci.writer;
      if (ci.penciller) out.artist = ci.penciller;
      if (ci.summary) out.description = ci.summary;
      if (ci.genre) out.genres = ci.genre.split(',').map((g) => g.trim()).filter(Boolean);
    }
    const dj = joinPath(dir, 'details.json');
    if (await this.fs.exists(dj)) {
      try {
        const j = JSON.parse(await this.fs.readText(dj)) as Record<string, unknown>;
        const str = (k: string) => (typeof j[k] === 'string' && j[k] ? (j[k] as string) : undefined);
        if (str('title')) out.title = str('title');
        if (str('author')) out.author = str('author');
        if (str('artist')) out.artist = str('artist');
        if (str('description')) out.description = str('description');
        if (Array.isArray(j.genres)) out.genres = j.genres.filter((g): g is string => typeof g === 'string');
        if (typeof j.status === 'string' && (STATUSES as string[]).includes(j.status)) out.status = j.status as PublicationStatus;
      } catch {
        // Invalid details.json is ignored; lower-precedence metadata stands.
      }
    }
    const cover = await this.cover(dir, chapters).catch(() => undefined);
    if (cover) out.coverUrl = cover;
    return out;
  }

  async getMangaDetails(manga: MangaKey): Promise<MangaDetails> {
    const dir = this.dirFor(manga.url);
    if (!(await this.fs.exists(dir))) throw new SourceError('NOT_FOUND', manga.url);
    return this.metadata(dir, manga.url.replace(/^\d+:/, ''));
  }

  /** LOC-03: newest first (source order), number from ComicInfo, else the name. */
  async getChapters(manga: MangaKey): Promise<ChapterInfo[]> {
    const dir = this.dirFor(manga.url);
    if (!(await this.fs.exists(dir))) throw new SourceError('NOT_FOUND', manga.url);
    const out: ChapterInfo[] = [];
    for (const e of await this.chapterEntries(dir)) {
      const name = e.isDirectory ? e.name : e.name.replace(/\.(cbz|zip)$/i, '');
      const ci = e.isDirectory ? null : await this.archiveComicInfo(e.path);
      const fromCi = ci?.number !== undefined ? Number(ci.number) : NaN;
      out.push({ url: `${manga.url}/${e.name}`, name: ci?.title || name, number: Number.isFinite(fromCi) ? fromCi : parseChapterNumber(name), uploadDate: Math.round(e.modifiedAt) });
    }
    return out.reverse();
  }

  private chapterPath(url: string): string {
    const i = url.indexOf('/');
    if (i < 0) throw new SourceError('NOT_FOUND', url);
    const entry = url.slice(i + 1);
    if (!entry || entry.includes('/') || entry === '..') throw new SourceError('NOT_FOUND', url);
    return joinPath(this.dirFor(url.slice(0, i)), entry);
  }

  /** LOC-05: pages straight from the folder or the archive's central directory. */
  async storedPages(chapterUrl: string): Promise<StoredPage[]> {
    const p = this.chapterPath(chapterUrl);
    if (!(await this.fs.exists(p))) throw new SourceError('NOT_FOUND', chapterUrl);
    const pages = await chapterImages(this.fs, p);
    if (!pages.length) throw new SourceError('PARSE', 'no pages');
    return pages;
  }

  async getPages(chapter: { url: string }): Promise<PageInfo[]> {
    return (await this.storedPages(chapter.url)).map((p, index) => ({ index, imageUrl: p.key }));
  }

  async resolvePage(page: PageInfo): Promise<ResolvedPage> {
    return { imageUrl: page.imageUrl ?? '' };
  }

  async getImageRequest(page: ResolvedPage): Promise<HttpRequestSpec> {
    return { url: page.imageUrl };
  }

  async resolveUrl(): Promise<null> {
    return null;
  }

  async getWebUrl(): Promise<null> {
    return null;
  }
}

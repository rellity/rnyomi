/**
 * Source contract as seen by the rest of the app (docs/spec/04-plugin-system.md §2).
 * Plugin sources and the built-in local source both implement `Source` (ARC-02).
 */

export interface PagedResult<T> {
  items: T[];
  hasNextPage: boolean;
}

export interface MangaKey {
  url: string;
}

export interface MangaRef extends MangaKey {
  title: string;
  coverUrl?: string;
}

export type PublicationStatus = 'unknown' | 'ongoing' | 'completed' | 'hiatus' | 'cancelled' | 'licensed';

export interface MangaDetails {
  title?: string;
  author?: string;
  artist?: string;
  description?: string;
  genres?: string[];
  status?: PublicationStatus;
  coverUrl?: string;
}

export interface ChapterKey {
  url: string;
}

export interface ChapterInfo extends ChapterKey {
  name: string;
  number?: number;
  volume?: number;
  scanlator?: string;
  uploadDate?: number;
}

export type ImageTransform =
  | { type: 'tiles'; cols: number; rows: number; order: number[] }
  | { type: 'xor'; key: string }
  | { type: 'aes'; mode: 'cbc' | 'ctr'; key: string; iv: string };

export interface PageInfo {
  index: number;
  imageUrl?: string;
  pageUrl?: string;
  headers?: Record<string, string>;
  transform?: ImageTransform;
}

export interface ResolvedPage {
  imageUrl: string;
  headers?: Record<string, string>;
  transform?: ImageTransform;
}

export interface HttpRequestSpec {
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'HEAD';
  headers?: Record<string, string>;
  body?: string | { form: Record<string, string> } | { json: unknown };
  timeoutMs?: number;
  responseType?: 'text' | 'base64' | 'json';
  followRedirects?: boolean;
}

// ---- filters (§2.2) ---------------------------------------------------------

export interface SelectOption {
  value: string;
  label: string;
}

export type Filter =
  | { type: 'header'; name: string }
  | { type: 'separator' }
  | { type: 'text'; key: string; name: string; placeholder?: string }
  | { type: 'checkbox'; key: string; name: string; default?: boolean }
  | { type: 'tristate'; key: string; name: string; default?: TriStateValue }
  | { type: 'select'; key: string; name: string; options: SelectOption[]; default?: string }
  | { type: 'sort'; key: string; name: string; options: SelectOption[]; default?: SortValue }
  | { type: 'group'; key: string; name: string; children: (CheckboxFilter | TriStateFilter)[] };

export type CheckboxFilter = Extract<Filter, { type: 'checkbox' }>;
export type TriStateFilter = Extract<Filter, { type: 'tristate' }>;
export type TriStateValue = 'ignore' | 'include' | 'exclude';
export interface SortValue {
  value: string;
  ascending: boolean;
}

export interface FilterValue {
  key: string;
  value: string | boolean | TriStateValue | SortValue | FilterValue[];
}

// ---- preferences (§2.3) -------------------------------------------------------

export type PreferenceDef =
  | { type: 'switch'; key: string; title: string; summary?: string; default: boolean }
  | { type: 'list'; key: string; title: string; summary?: string; options: SelectOption[]; default: string }
  | { type: 'text'; key: string; title: string; summary?: string; default: string; secret?: boolean }
  /** Several values from a list. Mihon extensions only (MHN-07). */
  | { type: 'multi'; key: string; title: string; summary?: string; options: SelectOption[]; default: string[] };

export type UrlMatch =
  | { type: 'manga'; manga: MangaKey }
  | { type: 'chapter'; manga: MangaKey; chapter: ChapterKey };

// ---- source -------------------------------------------------------------------

export interface SourceInfo {
  id: string;
  name: string;
  lang: string;
  baseUrl: string | null;
  supportsLatest: boolean;
  pluginId: string | null;
  nsfw: boolean;
}

/** Calls accept an AbortSignal so callers can cancel (PLG-16, BRW-06). */
export interface CallOptions {
  signal?: AbortSignal;
  /** Download progress of an image, 0..1, where the source can report it. */
  onProgress?: (fraction: number) => void;
}

export interface Source {
  readonly info: SourceInfo;
  getPopular(page: number, opts?: CallOptions): Promise<PagedResult<MangaRef>>;
  getLatest(page: number, opts?: CallOptions): Promise<PagedResult<MangaRef>>;
  search(query: string, page: number, filters: FilterValue[], opts?: CallOptions): Promise<PagedResult<MangaRef>>;
  getFilters(opts?: CallOptions): Promise<Filter[]>;
  getMangaDetails(manga: MangaKey, opts?: CallOptions): Promise<MangaDetails>;
  getChapters(manga: MangaKey, opts?: CallOptions): Promise<ChapterInfo[]>;
  getPages(chapter: ChapterKey, opts?: CallOptions): Promise<PageInfo[]>;
  resolvePage(page: PageInfo, opts?: CallOptions): Promise<ResolvedPage>;
  getImageRequest(page: ResolvedPage, opts?: CallOptions): Promise<HttpRequestSpec>;
  resolveUrl(url: string, opts?: CallOptions): Promise<UrlMatch | null>;
  getWebUrl(manga: MangaKey, opts?: CallOptions): Promise<string | null>;
}

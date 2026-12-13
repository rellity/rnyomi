/**
 * Validation of values returned by plugins (PLG-09, PLG-11). Everything that
 * crosses the sandbox boundary goes through here before the app uses it.
 */
import { SourceError } from './errors';
import type {
  ChapterInfo,
  Filter,
  HttpRequestSpec,
  ImageTransform,
  MangaDetails,
  MangaRef,
  PagedResult,
  PageInfo,
  PreferenceDef,
  PublicationStatus,
  ResolvedPage,
  UrlMatch,
} from './types';

export const MAX_URL_LENGTH = 2048;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v.trim() : undefined);
const optStr = (v: unknown): string | undefined => {
  const s = str(v);
  return s === undefined ? undefined : s;
};
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const isHttpUrl = (s: string) => /^https?:\/\/[^\s]+$/i.test(s);
const parseError = (what: string) => new SourceError('PARSE', `invalid ${what}`);

function validUrlKey(v: unknown): string | null {
  const s = str(v);
  return s && s.length <= MAX_URL_LENGTH ? s : null;
}

export interface ValidationReport {
  dropped: number;
  reasons: string[];
}

export function validateMangaRef(v: unknown): MangaRef | string {
  if (!isRec(v)) return 'not an object';
  const url = validUrlKey(v.url);
  if (!url) return 'missing or too long url';
  const title = str(v.title);
  if (!title) return 'missing title';
  const coverUrl = optStr(v.coverUrl);
  return coverUrl && isHttpUrl(coverUrl) ? { url, title, coverUrl } : { url, title };
}

/** Drops invalid items, keeps the rest (PLG-09) and de-duplicates by url. */
export function validatePagedResult(v: unknown, report?: ValidationReport): PagedResult<MangaRef> {
  if (!isRec(v) || !Array.isArray(v.items) || typeof v.hasNextPage !== 'boolean') throw parseError('PagedResult');
  const seen = new Set<string>();
  const items: MangaRef[] = [];
  for (const raw of v.items) {
    const r = validateMangaRef(raw);
    if (typeof r === 'string') {
      if (report) {
        report.dropped++;
        report.reasons.push(r);
      }
      continue;
    }
    if (seen.has(r.url)) continue;
    seen.add(r.url);
    items.push(r);
  }
  return { items, hasNextPage: v.hasNextPage };
}

const statuses: readonly PublicationStatus[] = ['unknown', 'ongoing', 'completed', 'hiatus', 'cancelled', 'licensed'];

export function validateMangaDetails(v: unknown): MangaDetails {
  if (!isRec(v)) throw parseError('MangaDetails');
  const out: MangaDetails = {};
  for (const k of ['title', 'author', 'artist', 'description'] as const) {
    if (typeof v[k] === 'string') out[k] = (v[k] as string).trim();
  }
  if (Array.isArray(v.genres)) {
    out.genres = [...new Set(v.genres.filter((g): g is string => typeof g === 'string').map((g) => g.trim()).filter(Boolean))];
  }
  if (typeof v.status === 'string') out.status = statuses.includes(v.status as PublicationStatus) ? (v.status as PublicationStatus) : 'unknown';
  if (typeof v.coverUrl === 'string') {
    const c = v.coverUrl.trim();
    if (c === '' || isHttpUrl(c)) out.coverUrl = c;
  }
  return out;
}

/** Keeps the first occurrence of each url, in order (PLG-11). */
export function validateChapters(v: unknown, report?: ValidationReport): ChapterInfo[] {
  if (!Array.isArray(v)) throw parseError('chapter list');
  const seen = new Set<string>();
  const out: ChapterInfo[] = [];
  for (const raw of v) {
    const url = isRec(raw) ? validUrlKey(raw.url) : null;
    const name = isRec(raw) ? str(raw.name) : undefined;
    if (!isRec(raw) || !url || !name) {
      if (report) {
        report.dropped++;
        report.reasons.push('chapter missing url or name');
      }
      continue;
    }
    if (seen.has(url)) continue;
    seen.add(url);
    const c: ChapterInfo = { url, name };
    const number = num(raw.number);
    const volume = num(raw.volume);
    const uploadDate = num(raw.uploadDate);
    const scanlator = optStr(raw.scanlator);
    if (number !== undefined) c.number = number;
    if (volume !== undefined) c.volume = volume;
    if (uploadDate !== undefined && uploadDate > 0) c.uploadDate = Math.round(uploadDate);
    if (scanlator) c.scanlator = scanlator;
    out.push(c);
  }
  return out;
}

function validHeaders(v: unknown): Record<string, string> | undefined {
  if (!isRec(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) if (typeof val === 'string') out[k] = val;
  return out;
}

export function validateTransform(v: unknown): ImageTransform | undefined {
  if (!isRec(v)) return undefined;
  if (v.type === 'tiles') {
    const cols = num(v.cols);
    const rows = num(v.rows);
    const order = Array.isArray(v.order) ? v.order : null;
    if (!cols || !rows || !order || order.length !== cols * rows) throw parseError('tiles transform');
    const n = cols * rows;
    if (!order.every((i) => Number.isInteger(i) && i >= 0 && i < n) || new Set(order).size !== n) throw parseError('tiles order');
    return { type: 'tiles', cols, rows, order: order as number[] };
  }
  if (v.type === 'xor' && typeof v.key === 'string') return { type: 'xor', key: v.key };
  if (v.type === 'aes' && (v.mode === 'cbc' || v.mode === 'ctr') && typeof v.key === 'string' && typeof v.iv === 'string') {
    return { type: 'aes', mode: v.mode, key: v.key, iv: v.iv };
  }
  throw parseError('image transform');
}

/** Pages must have contiguous 0-based indexes and an imageUrl or pageUrl. */
export function validatePages(v: unknown): PageInfo[] {
  if (!Array.isArray(v)) throw parseError('page list');
  const pages = v.map((raw, i): PageInfo => {
    if (!isRec(raw) || raw.index !== i) throw parseError(`page ${i} index`);
    const imageUrl = optStr(raw.imageUrl);
    const pageUrl = optStr(raw.pageUrl);
    if (!imageUrl && !pageUrl) throw parseError(`page ${i} url`);
    if (imageUrl && !isHttpUrl(imageUrl)) throw parseError(`page ${i} imageUrl`);
    const p: PageInfo = { index: i };
    if (imageUrl) p.imageUrl = imageUrl;
    if (pageUrl) p.pageUrl = pageUrl;
    const headers = validHeaders(raw.headers);
    if (headers) p.headers = headers;
    const t = validateTransform(raw.transform);
    if (t) p.transform = t;
    return p;
  });
  return pages;
}

export function validateResolvedPage(v: unknown): ResolvedPage {
  if (!isRec(v)) throw parseError('resolved page');
  const imageUrl = str(v.imageUrl);
  if (!imageUrl || !isHttpUrl(imageUrl)) throw parseError('resolved page imageUrl');
  const out: ResolvedPage = { imageUrl };
  const headers = validHeaders(v.headers);
  if (headers) out.headers = headers;
  const t = validateTransform(v.transform);
  if (t) out.transform = t;
  return out;
}

export function validateHttpRequest(v: unknown): HttpRequestSpec {
  if (!isRec(v)) throw parseError('image request');
  const url = str(v.url);
  if (!url || !isHttpUrl(url)) throw parseError('image request url');
  const req: HttpRequestSpec = { url };
  const headers = validHeaders(v.headers);
  if (headers) req.headers = headers;
  if (typeof v.method === 'string' && ['GET', 'POST', 'PUT', 'DELETE', 'HEAD'].includes(v.method)) {
    req.method = v.method as HttpRequestSpec['method'];
  }
  return req;
}

export function validateUrlMatch(v: unknown): UrlMatch | null {
  if (v === null || v === undefined) return null;
  if (!isRec(v) || !isRec(v.manga)) throw parseError('url match');
  const manga = validUrlKey(v.manga.url);
  if (!manga) throw parseError('url match manga');
  if (v.type === 'manga') return { type: 'manga', manga: { url: manga } };
  if (v.type === 'chapter' && isRec(v.chapter)) {
    const chapter = validUrlKey(v.chapter.url);
    if (chapter) return { type: 'chapter', manga: { url: manga }, chapter: { url: chapter } };
  }
  throw parseError('url match');
}

const opts = (v: unknown) =>
  Array.isArray(v) && v.every((o) => isRec(o) && typeof o.value === 'string' && typeof o.label === 'string');

function validFilter(f: unknown, nested = false): Filter | null {
  if (!isRec(f) || typeof f.type !== 'string') return null;
  const name = str(f.name) ?? '';
  const key = str(f.key);
  switch (f.type) {
    case 'header':
      return nested ? null : { type: 'header', name };
    case 'separator':
      return nested ? null : { type: 'separator' };
    case 'text':
      return key && !nested ? { type: 'text', key, name, ...(typeof f.placeholder === 'string' ? { placeholder: f.placeholder } : {}) } : null;
    case 'checkbox':
      return key ? { type: 'checkbox', key, name, default: f.default === true } : null;
    case 'tristate':
      return key
        ? { type: 'tristate', key, name, default: f.default === 'include' || f.default === 'exclude' ? f.default : 'ignore' }
        : null;
    case 'select':
      if (!key || nested || !opts(f.options)) return null;
      return { type: 'select', key, name, options: f.options as { value: string; label: string }[], ...(typeof f.default === 'string' ? { default: f.default } : {}) };
    case 'sort': {
      if (!key || nested || !opts(f.options)) return null;
      const d = isRec(f.default) && typeof f.default.value === 'string' ? { value: f.default.value, ascending: f.default.ascending === true } : undefined;
      return { type: 'sort', key, name, options: f.options as { value: string; label: string }[], ...(d ? { default: d } : {}) };
    }
    case 'group': {
      if (!key || nested || !Array.isArray(f.children)) return null;
      const children = f.children.map((c) => validFilter(c, true)).filter((c): c is Extract<Filter, { type: 'checkbox' | 'tristate' }> => c?.type === 'checkbox' || c?.type === 'tristate');
      return { type: 'group', key, name, children };
    }
    default:
      return null;
  }
}

/** Unknown or malformed filters are dropped rather than failing the screen. */
export function validateFilters(v: unknown): Filter[] {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v)) throw parseError('filter list');
  return v.map((f) => validFilter(f)).filter((f): f is Filter => f !== null);
}

export function validatePreferences(v: unknown): PreferenceDef[] {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v)) throw parseError('preference list');
  const out: PreferenceDef[] = [];
  for (const p of v) {
    if (!isRec(p) || typeof p.key !== 'string' || typeof p.title !== 'string') continue;
    if (p.type === 'switch' && typeof p.default === 'boolean') {
      out.push({ type: 'switch', key: p.key, title: p.title, default: p.default, ...(typeof p.summary === 'string' ? { summary: p.summary } : {}) });
    } else if (p.type === 'list' && opts(p.options) && typeof p.default === 'string') {
      out.push({ type: 'list', key: p.key, title: p.title, options: p.options as { value: string; label: string }[], default: p.default });
    } else if (p.type === 'text' && typeof p.default === 'string') {
      out.push({ type: 'text', key: p.key, title: p.title, default: p.default, secret: p.secret === true });
    }
  }
  return out;
}

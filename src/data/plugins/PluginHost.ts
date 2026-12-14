/**
 * Runs installed plugins: one QuickJsSandbox per plugin, created lazily and
 * disposed when idle (PLG-16). Binds the host API (spec 04 §4) and exposes
 * each plugin source through the domain `Source` interface with validated
 * results (PLG-09..11).
 */
import { HOST_API_VERSION } from '../../domain/plugins/semver';
import type { LogLine } from '../../domain/plugins/types';
import { SourceError } from '../../domain/sources/errors';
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
  PreferenceDef,
  ResolvedPage,
  Source,
  SourceInfo,
  UrlMatch,
} from '../../domain/sources/types';
import {
  validateChapters,
  validateFilters,
  validateHttpRequest,
  validateMangaDetails,
  validatePagedResult,
  validatePages,
  validatePreferences,
  validateResolvedPage,
  validateUrlMatch,
} from '../../domain/sources/validate';
import type { Database } from '../db/driver';
import { SECRET_MARKER, secretKey, type SecretStore } from './secrets';
import type { BundleStore } from './BundleStore';
import { aesDecrypt, hashes, randomBytes, type BytesLike } from './host/crypto';
import { utf8Decode, utf8Encode } from './host/encoding';
import { HtmlStore } from './host/html';
import type { HttpClient } from './host/http';
import { DEFAULT_RATE_LIMIT, RateLimiter, type RateLimit } from './host/RateLimiter';
import { buildUrl, parseUrl, resolveUrl, type BuildUrlInput } from './host/url';
import { QuickJsSandbox, type HostBindings, type SandboxLimits } from './runtime/QuickJsSandbox';

export interface PluginMetaSource {
  key: string;
  name: string;
  lang: string;
  baseUrl?: string;
  supportsLatest: boolean;
  rateLimit?: RateLimit;
}

export interface PluginMeta {
  id: string;
  version: string;
  apiVersion: string;
  sources: PluginMetaSource[];
}

export function validateMeta(v: unknown): PluginMeta {
  const bad = (why: string) => new SourceError('PLUGIN_ERROR', `invalid meta: ${why}`);
  if (!v || typeof v !== 'object') throw bad('not an object');
  const m = v as Record<string, unknown>;
  for (const k of ['id', 'version', 'apiVersion'] as const) if (typeof m[k] !== 'string' || !m[k]) throw bad(k);
  if (!Array.isArray(m.sources) || m.sources.length === 0) throw bad('sources');
  const keys = new Set<string>();
  const sources = m.sources.map((raw): PluginMetaSource => {
    const s = raw as Record<string, unknown>;
    if (!s || typeof s.key !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(s.key)) throw bad('source key');
    if (keys.has(s.key)) throw bad(`duplicate source key ${s.key}`);
    keys.add(s.key);
    if (typeof s.name !== 'string' || typeof s.lang !== 'string') throw bad(`source ${s.key}`);
    const out: PluginMetaSource = { key: s.key, name: s.name, lang: s.lang, supportsLatest: s.supportsLatest === true };
    if (typeof s.baseUrl === 'string') out.baseUrl = s.baseUrl;
    const rl = s.rateLimit as Record<string, unknown> | undefined;
    if (rl && typeof rl.perSecond === 'number' && typeof rl.concurrent === 'number') {
      // Plugins may only make limits stricter (PLG-19).
      out.rateLimit = {
        perSecond: Math.max(0.1, Math.min(rl.perSecond, DEFAULT_RATE_LIMIT.perSecond)),
        concurrent: Math.max(1, Math.min(Math.floor(rl.concurrent), DEFAULT_RATE_LIMIT.concurrent)),
      };
    }
    return out;
  });
  return { id: m.id as string, version: m.version as string, apiVersion: m.apiVersion as string, sources };
}

export const sourceIdOf = (pluginId: string, key: string) => `${pluginId}/${key}`;

const LOG_LIMIT = 1000;

interface Runtime {
  pluginId: string;
  sandbox: QuickJsSandbox;
  html: HtmlStore;
  headers: Map<string, Record<string, string>>;
  meta: PluginMeta;
  idleTimer: ReturnType<typeof setTimeout> | null;
  consecutiveOom: number;
}

export interface PluginHostOptions {
  db: Database;
  http: HttpClient;
  bundles: BundleStore;
  hostVersion: string;
  locale: () => string;
  limits?: Partial<SandboxLimits>;
  /** Dispose idle sandboxes after this long (spec: 5 minutes). */
  idleMs?: number;
  /** NFR-18: where `secret` preference values live; without it they stay in the database. */
  secrets?: SecretStore;
}

interface PluginRow {
  id: string;
  version: string;
  enabled: number;
  status: string;
  bundlePath: string;
  nsfw: number;
}

export class PluginHost {
  private readonly runtimes = new Map<string, Promise<Runtime>>();
  private readonly logs = new Map<string, LogLine[]>();
  private readonly prefCache = new Map<string, Map<string, unknown>>();

  constructor(private readonly opts: PluginHostOptions) {}

  // ---- logs & prefs -------------------------------------------------------

  log(pluginId: string, level: LogLine['level'], message: string): void {
    const list = this.logs.get(pluginId) ?? [];
    list.push({ at: Date.now(), level, message: message.slice(0, 2000) });
    if (list.length > LOG_LIMIT) list.splice(0, list.length - LOG_LIMIT);
    this.logs.set(pluginId, list);
  }

  getLogs(pluginId: string): LogLine[] {
    return [...(this.logs.get(pluginId) ?? [])];
  }

  private prefs(sourceId: string): Map<string, unknown> {
    let m = this.prefCache.get(sourceId);
    if (!m) {
      m = new Map();
      for (const r of this.opts.db.all<{ key: string; value: string }>('SELECT key, value FROM source_pref WHERE sourceId = ?', [sourceId])) {
        try {
          if (r.value === SECRET_MARKER) {
            const v = this.opts.secrets?.get(secretKey(sourceId, r.key));
            m.set(r.key, v == null ? null : JSON.parse(v));
          } else {
            m.set(r.key, JSON.parse(r.value));
          }
        } catch {
          // ignore corrupt value
        }
      }
      this.prefCache.set(sourceId, m);
    }
    return m;
  }

  getPrefValues(sourceId: string): Record<string, unknown> {
    return Object.fromEntries(this.prefs(sourceId));
  }

  /** Persists a preference and recreates the source instance (PLG-13). */
  setPref(sourceId: string, key: string, value: unknown): void {
    this.writePref(sourceId, key, value);
    const slash = sourceId.lastIndexOf('/');
    const pluginId = sourceId.slice(0, slash);
    const runtime = this.runtimes.get(pluginId);
    void runtime?.then((r) => {
      r.sandbox.resetSource(sourceId.slice(slash + 1));
      r.headers.delete(sourceId.slice(slash + 1));
    });
  }

  clearPrefCache(sourceId: string): void {
    this.prefCache.delete(sourceId);
  }

  // ---- sandbox lifecycle --------------------------------------------------

  /** Creates a sandbox with the full host API bound for `pluginId`. */
  async createSandbox(
    pluginId: string,
    bundle: string,
    html = new HtmlStore(),
  ): Promise<{ sandbox: QuickJsSandbox; meta: PluginMeta; headers: Map<string, Record<string, string>> }> {
    const limiters = new Map<string, RateLimiter>();
    const headers = new Map<string, Record<string, string>>();
    let meta: PluginMeta | null = null;
    const limiterFor = (key: string) => {
      let l = limiters.get(key);
      if (!l) {
        l = new RateLimiter(meta?.sources.find((s) => s.key === key)?.rateLimit ?? DEFAULT_RATE_LIMIT);
        limiters.set(key, l);
      }
      return l;
    };
    const sid = (key: unknown) => sourceIdOf(pluginId, String(key));

    const bindings: HostBindings = {
      sync: {
        'html.parse': (h, base) => html.parse(h as string, (base as string | null) ?? undefined),
        'html.select': (id, css) => html.select(id as number, css as string),
        'html.selectFirst': (id, css) => html.selectFirst(id as number, css as string),
        'html.is': (id, css) => html.is(id as number, css as string),
        'html.text': (id) => html.text(id as number),
        'html.ownText': (id) => html.ownText(id as number),
        'html.html': (id) => html.html(id as number),
        'html.outerHtml': (id) => html.outerHtml(id as number),
        'html.attr': (id, n) => html.attr(id as number, n as string),
        'html.absUrl': (id, n) => html.absUrl(id as number, n as string),
        'html.parent': (id) => html.parent(id as number),
        'html.children': (id) => html.children(id as number),
        'html.next': (id) => html.next(id as number),
        'html.prev': (id) => html.prev(id as number),
        'url.resolve': (b, r) => resolveUrl(b as string, r as string),
        'url.parse': (u) => parseUrl(u as string),
        'url.build': (p) => buildUrl(p as BuildUrlInput),
        'enc.utf8Encode': (s) => utf8Encode(s as string),
        'enc.utf8Decode': (b) => utf8Decode(b as Uint8Array),
        'crypto.md5': (v) => hashes.md5(v as BytesLike),
        'crypto.sha1': (v) => hashes.sha1(v as BytesLike),
        'crypto.sha256': (v) => hashes.sha256(v as BytesLike),
        'crypto.hmacSha256': (k, d) => hashes.hmacSha256(k as BytesLike, d as BytesLike),
        'crypto.aesDecrypt': (p) => aesDecrypt(p as Parameters<typeof aesDecrypt>[0]),
        'crypto.randomBytes': (n) => randomBytes(n as number),
        'prefs.get': (key, k) => (key === null ? null : (this.prefs(sid(key)).get(k as string) ?? null)),
        'prefs.set': (key, k, v) => {
          if (key !== null) this.setPrefValueOnly(sid(key), k as string, v);
          return null;
        },
        log: (level, message) => {
          const lvl = (['debug', 'info', 'warn', 'error'] as const).find((l) => l === level) ?? 'info';
          this.log(pluginId, lvl, String(message));
          return null;
        },
        env: () => ({ hostVersion: this.opts.hostVersion, apiVersion: HOST_API_VERSION, locale: this.opts.locale() }),
      },
      async: {
        'http.request': async (signal, key, req) => {
          const k = key === null ? '' : String(key);
          return this.opts.http.request({ limiter: limiterFor(k), defaultHeaders: headers.get(k) ?? {}, signal }, req as HttpRequestSpec);
        },
        sleep: (signal, ms) =>
          new Promise<null>((resolve, reject) => {
            const t = setTimeout(() => resolve(null), Math.min(Math.max(Number(ms) || 0, 0), 10_000));
            signal.addEventListener('abort', () => {
              clearTimeout(t);
              reject(new SourceError('CANCELLED'));
            });
          }),
      },
    };

    const sandbox = await QuickJsSandbox.create(bindings, this.opts.limits);
    try {
      sandbox.load(bundle, `${pluginId}.js`);
      meta = validateMeta(sandbox.meta());
    } catch (e) {
      sandbox.dispose();
      throw e;
    } finally {
      html.clear();
    }
    return { sandbox, meta, headers };
  }

  /** Prefs written by the plugin itself do not recreate the source. */
  private setPrefValueOnly(sourceId: string, key: string, value: unknown) {
    this.writePref(sourceId, key, value);
  }

  private secretKeys = new Map<string, Set<string>>();

  /** Records which preference keys a source declares `secret` (from its preference definitions). */
  markSecretKeys(sourceId: string, keys: string[]): void {
    const set = this.secretKeys.get(sourceId) ?? new Set<string>();
    keys.forEach((k) => set.add(k));
    this.secretKeys.set(sourceId, set);
    // Move any plain values already stored for these keys into the secret store.
    for (const k of keys) {
      const row = this.opts.db.get<{ value: string }>('SELECT value FROM source_pref WHERE sourceId = ? AND key = ?', [sourceId, k]);
      if (row && row.value !== SECRET_MARKER) this.writePref(sourceId, k, this.prefs(sourceId).get(k));
    }
  }

  private isSecret(sourceId: string, key: string): boolean {
    if (!this.opts.secrets) return false;
    if (this.secretKeys.get(sourceId)?.has(key)) return true;
    return this.opts.db.get<{ value: string }>('SELECT value FROM source_pref WHERE sourceId = ? AND key = ?', [sourceId, key])?.value === SECRET_MARKER;
  }

  private writePref(sourceId: string, key: string, value: unknown): void {
    const json = JSON.stringify(value ?? null);
    let stored = json;
    if (this.isSecret(sourceId, key)) {
      this.opts.secrets!.set(secretKey(sourceId, key), json);
      stored = SECRET_MARKER;
    }
    this.opts.db.run(
      'INSERT INTO source_pref (sourceId, key, value) VALUES (?, ?, ?) ON CONFLICT(sourceId, key) DO UPDATE SET value = excluded.value',
      [sourceId, key, stored],
    );
    this.prefs(sourceId).set(key, value);
  }

  /** Deletes a source's preferences, including secret values (uninstall). */
  deletePrefs(sourceId: string): void {
    for (const r of this.opts.db.all<{ key: string; value: string }>('SELECT key, value FROM source_pref WHERE sourceId = ?', [sourceId])) {
      if (r.value === SECRET_MARKER) this.opts.secrets?.delete(secretKey(sourceId, r.key));
    }
    this.opts.db.run('DELETE FROM source_pref WHERE sourceId = ?', [sourceId]);
    this.clearPrefCache(sourceId);
  }

  private pluginRow(pluginId: string): PluginRow | undefined {
    return this.opts.db.get<PluginRow>('SELECT id, version, enabled, status, bundlePath, nsfw FROM plugin WHERE id = ?', [pluginId]);
  }

  private runtime(pluginId: string): Promise<Runtime> {
    let p = this.runtimes.get(pluginId);
    if (!p) {
      p = this.startRuntime(pluginId);
      this.runtimes.set(pluginId, p);
      p.catch(() => this.runtimes.delete(pluginId));
    }
    return p.then((r) => {
      this.touch(r);
      return r;
    });
  }

  private async startRuntime(pluginId: string): Promise<Runtime> {
    const row = this.pluginRow(pluginId);
    if (!row || !row.enabled || row.status !== 'ok') throw new SourceError('SOURCE_MISSING', pluginId);
    const bundle = await this.opts.bundles.read(row.bundlePath);
    if (bundle === null) throw new SourceError('SOURCE_MISSING', `bundle missing for ${pluginId}`);
    const html = new HtmlStore();
    const { sandbox, meta, headers } = await this.createSandbox(pluginId, bundle, html);
    return { pluginId, sandbox, html, headers, meta, idleTimer: null, consecutiveOom: 0 };
  }

  private touch(r: Runtime): void {
    if (r.idleTimer) clearTimeout(r.idleTimer);
    const idle = this.opts.idleMs ?? 5 * 60_000;
    r.idleTimer = setTimeout(() => this.disposePlugin(r.pluginId), idle);
  }

  /** Disposes the sandbox of `pluginId` (idle, uninstall, update, disable). */
  disposePlugin(pluginId: string): void {
    const p = this.runtimes.get(pluginId);
    this.runtimes.delete(pluginId);
    void p?.then(
      (r) => {
        if (r.idleTimer) clearTimeout(r.idleTimer);
        r.sandbox.dispose();
      },
      () => undefined,
    );
  }

  disposeAll(): void {
    for (const id of [...this.runtimes.keys()]) this.disposePlugin(id);
  }

  /** Calls a source method with per-call html cleanup and OOM recovery (PLG-15). */
  async call(sourceId: string, method: string, args: unknown[], signal?: AbortSignal): Promise<unknown> {
    const slash = sourceId.lastIndexOf('/');
    const pluginId = sourceId.slice(0, slash);
    const key = sourceId.slice(slash + 1);
    const r = await this.runtime(pluginId);
    if (!r.headers.has(key) && method !== 'getHeaders') {
      const h = await this.call(sourceId, 'getHeaders', [], signal).catch(() => null);
      const clean: Record<string, string> = {};
      if (h && typeof h === 'object') for (const [k, v] of Object.entries(h)) if (typeof v === 'string') clean[k] = v;
      r.headers.set(key, clean);
    }
    try {
      const out = await r.sandbox.call(key, method, args, signal);
      r.consecutiveOom = 0;
      return out;
    } catch (e) {
      if (e instanceof SourceError) {
        if (e.code !== 'UNSUPPORTED') this.log(pluginId, 'error', `${method} failed: ${e.message}`);
        if (e.code === 'OUT_OF_MEMORY' && ++r.consecutiveOom >= 2) this.disposePlugin(pluginId);
        if (r.sandbox.isBroken) this.disposePlugin(pluginId);
      }
      throw e;
    } finally {
      r.html.clear();
    }
  }

  async has(sourceId: string, method: string): Promise<boolean> {
    return (await this.call(sourceId, '__has', [method])) === true;
  }

  /** Returns a Source backed by this host. Throws SOURCE_MISSING for unknown sources. */
  source(info: SourceInfo): PluginSource {
    return new PluginSource(this, info);
  }
}

const unsupported = (e: unknown) => e instanceof SourceError && e.code === 'UNSUPPORTED';

export class PluginSource implements Source {
  constructor(
    private readonly host: PluginHost,
    readonly info: SourceInfo,
  ) {}

  private call(method: string, args: unknown[], opts?: CallOptions) {
    return this.host.call(this.info.id, method, args, opts?.signal);
  }

  async getPopular(page: number, opts?: CallOptions): Promise<PagedResult<MangaRef>> {
    return validatePagedResult(await this.call('getPopular', [page], opts));
  }

  async getLatest(page: number, opts?: CallOptions): Promise<PagedResult<MangaRef>> {
    if (!this.info.supportsLatest) throw new SourceError('UNSUPPORTED', 'getLatest');
    return validatePagedResult(await this.call('getLatest', [page], opts));
  }

  async search(query: string, page: number, filters: FilterValue[], opts?: CallOptions): Promise<PagedResult<MangaRef>> {
    return validatePagedResult(await this.call('search', [query, page, filters], opts));
  }

  async getFilters(opts?: CallOptions): Promise<Filter[]> {
    try {
      return validateFilters(await this.call('getFilters', [], opts));
    } catch (e) {
      if (unsupported(e)) return [];
      throw e;
    }
  }

  async getMangaDetails(manga: MangaKey, opts?: CallOptions): Promise<MangaDetails> {
    return validateMangaDetails(await this.call('getMangaDetails', [{ url: manga.url }], opts));
  }

  async getChapters(manga: MangaKey, opts?: CallOptions): Promise<ChapterInfo[]> {
    return validateChapters(await this.call('getChapters', [{ url: manga.url }], opts));
  }

  async getPages(chapter: { url: string }, opts?: CallOptions): Promise<PageInfo[]> {
    return validatePages(await this.call('getPages', [{ url: chapter.url }], opts));
  }

  async resolvePage(page: PageInfo, opts?: CallOptions): Promise<ResolvedPage> {
    try {
      return validateResolvedPage(await this.call('resolvePage', [page], opts));
    } catch (e) {
      if (unsupported(e) && page.imageUrl) {
        return { imageUrl: page.imageUrl, ...(page.headers ? { headers: page.headers } : {}), ...(page.transform ? { transform: page.transform } : {}) };
      }
      throw e;
    }
  }

  async getImageRequest(page: ResolvedPage, opts?: CallOptions): Promise<HttpRequestSpec> {
    try {
      return validateHttpRequest(await this.call('getImageRequest', [page], opts));
    } catch (e) {
      if (!unsupported(e)) throw e;
      const defaults = ((await this.call('getHeaders', [], opts).catch(() => null)) ?? {}) as Record<string, string>;
      return { url: page.imageUrl, headers: { ...defaults, ...(page.headers ?? {}) } };
    }
  }

  async resolveUrl(url: string, opts?: CallOptions): Promise<UrlMatch | null> {
    try {
      return validateUrlMatch(await this.call('resolveUrl', [url], opts));
    } catch (e) {
      if (unsupported(e)) return null;
      throw e;
    }
  }

  async getWebUrl(manga: MangaKey, opts?: CallOptions): Promise<string | null> {
    try {
      const v = await this.call('getWebUrl', [{ url: manga.url }], opts);
      return typeof v === 'string' && /^https?:\/\//.test(v) ? v : null;
    } catch (e) {
      if (unsupported(e)) return null;
      throw e;
    }
  }

  async getPreferences(opts?: CallOptions): Promise<PreferenceDef[]> {
    try {
      return validatePreferences(await this.call('getPreferences', [], opts));
    } catch (e) {
      if (unsupported(e)) return [];
      throw e;
    }
  }
}


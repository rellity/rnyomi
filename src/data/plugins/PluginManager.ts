/**
 * Repo and plugin management (docs/spec/04-plugin-system.md §1). Implements
 * the domain PluginService used by the Browse feature.
 */
import { MAX_INDEX_BYTES, normalizeRepoUrl, parseRepoIndex } from '../../domain/plugins/repoIndex';
import { isMihonLibSupported, isMihonPluginId, mihonPluginId, legacyEntriesToIndex, legacyLang, parseMihonDocument } from '../../domain/plugins/mihonIndex';
import { compareSemver, isApiSupported, parseSemver } from '../../domain/plugins/semver';
import {
  InstallError,
  RepoValidationError,
  type BusyState,
  type InstalledPlugin,
  type LogLine,
  type PluginCatalog,
  type PluginListing,
  type PluginRowState,
  type PluginService,
  type RepoEntry,
  type RepoIndex,
} from '../../domain/plugins/types';
import { SourceError } from '../../domain/sources/errors';
import type { PreferenceDef } from '../../domain/sources/types';
import type { Database } from '../db/driver';
import { bundlePath, pluginDir, versionDir, type BundleStore } from './BundleStore';
import { sha256Bytes } from './host/crypto';
import { utf8Decode } from './host/encoding';
import { sourceIdOf, type PluginHost } from './PluginHost';

export const MAX_BUNDLE_BYTES = 5 * 1024 * 1024;

export interface PluginManagerOptions {
  db: Database;
  host: PluginHost;
  bundles: BundleStore;
  fetch: typeof fetch;
  hostVersion: string;
  /** Debug builds may use http://localhost repos (PLG-01). */
  allowLocalHttp: boolean;
  /** Hours after which a repo index is considered stale. */
  refreshHours: () => number;
  /** Native host for Mihon extension APKs (MHN-02); null where it isn't built in. */
  mihon?: MihonInstaller | null;
  now?: () => number;
}

/** An extension the native Mihon host loaded. */
export interface MihonLoaded {
  pkg: string;
  name: string;
  versionName: string;
  lib: string;
  contentWarning: number;
  signatures: string[];
  sources: { id: string; name: string; lang: string; baseUrl: string | null; supportsLatest: boolean }[];
  /** Installed on the device as its own app (e.g. by Mihon), not by rnyomi (MHN-09). */
  shared?: boolean;
}

/** A shared extension whose signing key isn't trusted (MHN-09). */
export interface MihonUntrusted {
  pkg: string;
  name: string;
  versionName: string;
  lib: string | null;
  signature: string;
}

/** The part of the native Mihon host the plugin manager needs. */
export interface MihonInstaller {
  install(apkUrl: string, trustedKeys: string[], expectedPkg: string | null): Promise<MihonLoaded>;
  /** Resolves true when the extension is a shared app and the system uninstall dialog opened. */
  uninstall(pkg: string): Promise<boolean | void>;
  installed(): Promise<{ loaded: MihonLoaded[]; failed: { pkg: string; error: string }[]; untrusted?: MihonUntrusted[] }>;
  /** Signing keys of the user's repos; shared extensions signed with them load (MHN-09). */
  setRepoKeys?(keys: string[]): Promise<void>;
  trust?(key: string): Promise<void>;
  rescan?(): Promise<void>;
}

/** Marks plugin rows for shared extensions: rnyomi doesn't own their APK. */
const SHARED_PATH = 'shared';

const INSTALL_REASONS = ['download', 'hash', 'api_version', 'load', 'meta', 'storage', 'not_found', 'host_version', 'signature', 'unavailable'] as const;
const pkgOf = (pluginId: string) => pluginId.slice(pluginId.indexOf(':') + 1);

interface RepoRow {
  id: number;
  url: string;
  name: string;
  lastFetchedAt: number;
  lastError: string | null;
  indexJson: string | null;
}

interface PluginDbRow {
  id: string;
  repoId: number | null;
  name: string;
  version: string;
  apiVersion: string;
  lang: string;
  nsfw: number;
  enabled: number;
  status: 'ok' | 'incompatible' | 'load_failed';
  installedAt: number;
  iconPath: string | null;
}

async function fetchLimited(f: typeof fetch, url: string, limit: number): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await f(url, { headers: { Accept: 'application/json, */*' } });
  } catch (e) {
    throw new SourceError('NETWORK', e instanceof Error ? e.message : String(e));
  }
  if (!res.ok) throw new SourceError('HTTP', `HTTP ${res.status}`);
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (declared > limit) throw new SourceError('TOO_LARGE', `${declared} bytes`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > limit) throw new SourceError('TOO_LARGE', `${buf.length} bytes`);
  return buf;
}

export class PluginManager implements PluginService {
  private listeners = new Set<() => void>();
  private snapshot: PluginCatalog | null = null;
  private busy: Record<string, BusyState> = {};
  private refreshing = false;
  private repoErrors: Record<number, string> = {};
  private untrusted: MihonUntrusted[] = [];
  private reconciling: Promise<void> = Promise.resolve();
  private readonly now: () => number;

  constructor(private readonly o: PluginManagerOptions) {
    this.now = o.now ?? Date.now;
    this.markIncompatibleInstalled();
    this.ready = this.reconcileMihon({ keys: true });
  }

  /** Resolves once installed Mihon extensions have been checked against the native host. */
  readonly ready: Promise<void>;

  /** Runs reconciliations one at a time; failures are swallowed (the catalog stays as it was). */
  private reconcileMihon(opts: { keys?: boolean; rescan?: boolean } = {}): Promise<void> {
    this.reconciling = this.reconciling.then(() => this.doReconcile(opts)).catch(() => undefined);
    return this.reconciling;
  }

  /** Signing keys of every Mihon repo the user added. */
  private repoKeys(): string[] {
    const keys = new Set<string>();
    for (const r of this.repos()) for (const l of this.indexOf(r)?.plugins ?? []) if (l.mihon) keys.add(l.mihon.signingKey.toLowerCase());
    return [...keys];
  }

  /**
   * MHN-02: extensions the native host couldn't load are shown as failed (and vice versa).
   * MHN-09: extensions installed on the device as apps are added (or dropped when gone).
   */
  private async doReconcile(opts: { keys?: boolean; rescan?: boolean }): Promise<void> {
    const m = this.o.mihon;
    if (m && opts.keys && m.setRepoKeys) await m.setRepoKeys(this.repoKeys());
    else if (m && opts.rescan && m.rescan) await m.rescan();
    const state = m ? await m.installed() : { loaded: [], failed: [], untrusted: [] };
    let dirty = false;

    const rows = this.o.db
      .all<{ id: string; status: string; version: string; bundlePath: string }>('SELECT id, status, version, bundlePath FROM plugin')
      .filter((p) => isMihonPluginId(p.id));
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const ext of state.loaded) {
      if (!ext.shared) continue;
      const id = mihonPluginId(ext.pkg);
      const row = byId.get(id);
      if (row && row.version === ext.versionName && row.bundlePath === SHARED_PATH) continue;
      const found = this.findListing(id);
      const l = found?.listing;
      const langs = [...new Set(ext.sources.map((s) => legacyLang(s.lang)))];
      this.persist(
        {
          id,
          repoId: found?.repoId ?? null,
          name: l?.name ?? ext.name,
          version: ext.versionName,
          apiVersion: ext.lib,
          lang: l?.lang ?? (langs.length === 1 ? langs[0]! : 'multi'),
          nsfw: (l?.nsfw ?? false) || ext.contentWarning === 2,
          sha256: ext.signatures[0] ?? '',
          path: SHARED_PATH,
          iconUrl: l?.iconUrl ?? null,
        },
        ext.sources.map((s) => ({ key: s.id, name: s.name, lang: legacyLang(s.lang), baseUrl: s.baseUrl, supportsLatest: s.supportsLatest })),
      );
      byId.set(id, { id, status: 'ok', version: ext.versionName, bundlePath: SHARED_PATH });
      dirty = true;
    }

    const loaded = new Set(state.loaded.map((e) => e.pkg));
    const known = new Set([...loaded, ...state.failed.map((e) => e.pkg), ...(state.untrusted ?? []).map((e) => e.pkg)]);
    for (const r of byId.values()) {
      const pkg = pkgOf(r.id);
      if (m && r.bundlePath === SHARED_PATH && !known.has(pkg)) {
        this.removeRow(r.id); // the app was uninstalled from the device
        dirty = true;
        continue;
      }
      const want = loaded.has(pkg) ? 'ok' : m ? 'load_failed' : 'incompatible';
      if (want !== r.status) {
        this.o.db.run('UPDATE plugin SET status = ? WHERE id = ?', [want, r.id]);
        dirty = true;
      }
    }

    const untrusted = (state.untrusted ?? []).filter((u) => !byId.has(mihonPluginId(u.pkg)));
    if (dirty || JSON.stringify(untrusted) !== JSON.stringify(this.untrusted)) {
      this.untrusted = untrusted;
      this.changed();
    }
  }

  /** MHN-09: the user trusts the signing key of a shared extension, which then loads. */
  async trust(pluginId: string): Promise<void> {
    const u = this.untrusted.find((x) => mihonPluginId(x.pkg) === pluginId);
    if (!u || !this.o.mihon?.trust) throw new InstallError('not_found', pluginId);
    await this.o.mihon.trust(u.signature);
    await this.reconcileMihon();
  }

  // ---- observation ---------------------------------------------------------

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    this.snapshot = null;
    this.listeners.forEach((l) => l());
  }

  getCatalog(): PluginCatalog {
    this.snapshot ??= this.buildCatalog();
    return this.snapshot;
  }

  private repos(): RepoRow[] {
    return this.o.db.all<RepoRow>('SELECT id, url, name, lastFetchedAt, lastError, indexJson FROM repo ORDER BY id');
  }

  private indexOf(r: RepoRow): RepoIndex | null {
    if (!r.indexJson) return null;
    try {
      return JSON.parse(r.indexJson) as RepoIndex;
    } catch {
      return null;
    }
  }

  private installed(): InstalledPlugin[] {
    const rows = this.o.db.all<PluginDbRow>(
      'SELECT id, repoId, name, version, apiVersion, lang, nsfw, enabled, status, installedAt, iconPath FROM plugin ORDER BY name COLLATE NOCASE',
    );
    const sources = this.o.db.all<{ id: string; pluginId: string }>('SELECT id, pluginId FROM source WHERE pluginId IS NOT NULL');
    return rows.map((r) => ({
      id: r.id,
      repoId: r.repoId,
      name: r.name,
      version: r.version,
      apiVersion: r.apiVersion,
      lang: r.lang,
      nsfw: !!r.nsfw,
      enabled: !!r.enabled,
      status: r.status,
      installedAt: r.installedAt,
      iconUrl: r.iconPath,
      sourceIds: sources.filter((s) => s.pluginId === r.id).map((s) => s.id),
    }));
  }

  private compatibility(l: PluginListing): string | null {
    if (l.mihon) {
      if (!this.o.mihon) return 'mihon_unavailable';
      return isMihonLibSupported(l.apiVersion) ? null : 'api_version';
    }
    if (!isApiSupported(l.apiVersion)) return 'api_version';
    if (l.minHostVersion && parseSemver(this.o.hostVersion) && compareSemver(l.minHostVersion, this.o.hostVersion) > 0) return 'host_version';
    return null;
  }

  private buildCatalog(): PluginCatalog {
    const repoRows = this.repos();
    const repos: RepoEntry[] = repoRows.map(({ indexJson: _i, ...r }) => r);
    const installed = this.installed();
    const installedIds = new Set(installed.map((p) => p.id));
    const listings = new Map<string, { listing: PluginListing; repoId: number; repoName: string }[]>();
    for (const r of repoRows) {
      for (const l of this.indexOf(r)?.plugins ?? []) {
        const list = listings.get(l.id) ?? [];
        list.push({ listing: l, repoId: r.id, repoName: r.name });
        listings.set(l.id, list);
      }
    }
    const rows: PluginRowState[] = [];
    for (const p of installed) {
      // Updates come only from the repo the plugin was installed from (PLG-03).
      const fromRepo = listings.get(p.id)?.find((x) => x.repoId === p.repoId);
      const update =
        fromRepo && parseSemver(fromRepo.listing.version) && parseSemver(p.version) && compareSemver(fromRepo.listing.version, p.version) > 0 && !this.compatibility(fromRepo.listing)
          ? fromRepo.listing
          : null;
      rows.push({ kind: 'installed', plugin: p, update, repoName: repoRows.find((r) => r.id === p.repoId)?.name ?? null });
    }
    for (const u of this.untrusted) {
      const id = mihonPluginId(u.pkg);
      if (installedIds.has(id)) continue;
      const fromRepo = listings.get(id)?.[0];
      listings.delete(id);
      const listing: PluginListing = fromRepo?.listing ?? {
        id,
        name: u.name,
        version: u.versionName,
        apiVersion: u.lib ?? '',
        lang: 'other',
        nsfw: false,
        bundleUrl: '',
        iconUrl: null,
        sha256: u.signature,
        sources: [],
        minHostVersion: null,
      };
      rows.push({ kind: 'incompatible', listing: { ...listing, version: u.versionName }, repoName: fromRepo?.repoName ?? '', reason: 'untrusted' });
    }
    for (const [id, entries] of listings) {
      if (installedIds.has(id)) continue;
      const first = entries[0]!; // listed once even if several repos offer it (PLG-03)
      const reason = this.compatibility(first.listing);
      rows.push(
        reason
          ? { kind: 'incompatible', listing: first.listing, repoName: first.repoName, reason }
          : { kind: 'available', listing: first.listing, repoId: first.repoId, repoName: first.repoName },
      );
    }
    return { repos, rows, busy: { ...this.busy }, refreshing: this.refreshing, repoErrors: { ...this.repoErrors } };
  }

  /** PLG-06: plugins installed under an older host API stay but are marked incompatible. */
  private markIncompatibleInstalled(): void {
    for (const p of this.o.db.all<{ id: string; apiVersion: string; status: string }>('SELECT id, apiVersion, status FROM plugin')) {
      if (isMihonPluginId(p.id)) continue; // checked by reconcileMihon
      const want = isApiSupported(p.apiVersion) ? (p.status === 'incompatible' ? 'ok' : p.status) : 'incompatible';
      if (want !== p.status) this.o.db.run('UPDATE plugin SET status = ? WHERE id = ?', [want, p.id]);
    }
  }

  // ---- repos -----------------------------------------------------------------

  /**
   * Fetches a repo: an rnyomi plugin index, or a Mihon extension store in any of its
   * forms (repo.json, index_v2 protobuf, legacy index.min.json) (MHN-01).
   */
  private async fetchIndex(url: string): Promise<RepoIndex> {
    const bytes = await fetchLimited(this.o.fetch, url, MAX_INDEX_BYTES);
    const doc = parseMihonDocument(bytes);
    switch (doc.type) {
      case 'notMihon':
        return parseRepoIndex(utf8Decode(bytes), url);
      case 'store':
        return doc.index;
      case 'repoJson': {
        if (doc.indexV2) {
          const store = parseMihonDocument(await fetchLimited(this.o.fetch, new URL(doc.indexV2, url).toString(), MAX_INDEX_BYTES));
          if (store.type !== 'store') throw new RepoValidationError(['index_v2 is not an extension store']);
          return doc.name ? { ...store.index, name: doc.name } : store.index;
        }
        if (!doc.signingKey) throw new RepoValidationError(['repo.json has no signing key']);
        const base = url.slice(0, url.lastIndexOf('/'));
        const list = parseMihonDocument(await fetchLimited(this.o.fetch, `${base}/index.min.json`, MAX_INDEX_BYTES));
        if (list.type !== 'legacyList') throw new RepoValidationError(['index.min.json is not an extension list']);
        return legacyEntriesToIndex(list.entries, base, doc.name ?? new URL(url).host, doc.signingKey);
      }
      case 'legacyList': {
        if (!url.endsWith('/index.min.json')) throw new RepoValidationError(['use the repo.json URL']);
        const base = url.slice(0, -'/index.min.json'.length);
        const meta = parseMihonDocument(await fetchLimited(this.o.fetch, `${base}/repo.json`, MAX_INDEX_BYTES));
        if (meta.type !== 'repoJson' || !meta.signingKey) throw new RepoValidationError(['repo.json has no signing key']);
        return legacyEntriesToIndex(doc.entries, base, meta.name ?? new URL(url).host, meta.signingKey);
      }
    }
  }

  async addRepo(input: string): Promise<RepoEntry> {
    const url = normalizeRepoUrl(input, this.o.allowLocalHttp);
    if (this.o.db.get('SELECT id FROM repo WHERE url = ?', [url])) throw new RepoValidationError(['already_added']);
    let index: RepoIndex;
    try {
      index = await this.fetchIndex(url);
    } catch (e) {
      if (e instanceof RepoValidationError) throw e;
      throw new RepoValidationError([`fetch_failed: ${e instanceof SourceError ? e.code : String(e)}`]);
    }
    const r = this.o.db.run('INSERT INTO repo (url, name, lastFetchedAt, indexJson) VALUES (?, ?, ?, ?)', [
      url,
      index.name,
      this.now(),
      JSON.stringify(index),
    ]);
    this.changed();
    if (index.plugins.some((p) => p.mihon)) await this.reconcileMihon({ keys: true });
    return { id: r.lastInsertRowId, url, name: index.name, lastFetchedAt: this.now(), lastError: null };
  }

  /** Removing a repo keeps its installed plugins; they stop getting updates. */
  removeRepo(repoId: number): void {
    this.o.db.run('DELETE FROM repo WHERE id = ?', [repoId]);
    delete this.repoErrors[repoId];
    this.changed();
    void this.reconcileMihon({ keys: true });
  }

  async refreshRepos(force = false): Promise<void> {
    const staleBefore = this.now() - this.o.refreshHours() * 3600_000;
    const due = this.repos().filter((r) => force || r.lastFetchedAt < staleBefore || !r.indexJson);
    if (due.length === 0) {
      // Pulling to refresh also picks up extensions installed on the device meanwhile (MHN-09).
      if (force) await this.reconcileMihon({ rescan: true });
      return;
    }
    this.refreshing = true;
    this.changed();
    await Promise.all(
      due.map(async (r) => {
        try {
          const index = await this.fetchIndex(r.url);
          this.o.db.run('UPDATE repo SET name = ?, indexJson = ?, lastFetchedAt = ?, lastError = NULL WHERE id = ?', [
            index.name,
            JSON.stringify(index),
            this.now(),
            r.id,
          ]);
          delete this.repoErrors[r.id];
        } catch (e) {
          const msg = e instanceof SourceError ? e.code : e instanceof RepoValidationError ? 'invalid_index' : String(e);
          this.o.db.run('UPDATE repo SET lastError = ? WHERE id = ?', [msg, r.id]);
          this.repoErrors[r.id] = msg;
        }
      }),
    );
    this.refreshing = false;
    this.changed();
    await this.reconcileMihon({ keys: true });
  }

  // ---- install / update / uninstall -----------------------------------------

  private findListing(pluginId: string, repoId?: number | null): { listing: PluginListing; repoId: number } | null {
    for (const r of this.repos()) {
      if (repoId !== undefined && repoId !== null && r.id !== repoId) continue;
      const l = this.indexOf(r)?.plugins.find((p) => p.id === pluginId);
      if (l) return { listing: l, repoId: r.id };
    }
    return null;
  }

  private async withBusy<T>(pluginId: string, state: BusyState, fn: () => Promise<T>): Promise<T> {
    if (this.busy[pluginId]) throw new InstallError('storage', `${pluginId} is already ${this.busy[pluginId]}`);
    this.busy[pluginId] = state;
    this.changed();
    try {
      return await fn();
    } finally {
      delete this.busy[pluginId];
      this.changed();
    }
  }

  install(pluginId: string): Promise<void> {
    return this.withBusy(pluginId, 'installing', async () => {
      const found = this.findListing(pluginId);
      if (!found) throw new InstallError('not_found', pluginId);
      await this.installListing(found.listing, found.repoId, null);
    });
  }

  update(pluginId: string): Promise<void> {
    return this.withBusy(pluginId, 'updating', async () => {
      const row = this.o.db.get<{ repoId: number | null; version: string }>('SELECT repoId, version FROM plugin WHERE id = ?', [pluginId]);
      if (!row) throw new InstallError('not_found', pluginId);
      const found = row.repoId === null ? null : this.findListing(pluginId, row.repoId);
      if (!found) throw new InstallError('not_found', `${pluginId} is no longer offered by its repo`);
      await this.installListing(found.listing, found.repoId, row.version);
    });
  }

  /** MHN-02: the native host downloads, verifies the signing key and loads the APK. */
  private async installMihon(l: PluginListing & { mihon: NonNullable<PluginListing['mihon']> }, repoId: number): Promise<void> {
    if (!this.o.mihon) throw new InstallError('unavailable', l.id);
    let ext;
    try {
      ext = await this.o.mihon.install(l.bundleUrl, [l.mihon.signingKey], l.mihon.pkg);
    } catch (e) {
      const code = (e as { code?: unknown } | null)?.code;
      const reason = INSTALL_REASONS.find((r) => r === code) ?? 'load';
      throw new InstallError(reason, e instanceof Error ? e.message : String(e));
    }
    try {
      this.persist(
        { id: l.id, repoId, name: l.name, version: ext.versionName, apiVersion: ext.lib, lang: l.lang, nsfw: l.nsfw || ext.contentWarning === 2, sha256: ext.signatures[0] ?? l.sha256, path: l.id, iconUrl: l.iconUrl },
        ext.sources.map((s) => ({ key: s.id, name: s.name, lang: legacyLang(s.lang), baseUrl: s.baseUrl, supportsLatest: s.supportsLatest })),
      );
    } catch (e) {
      await this.o.mihon.uninstall(ext.pkg).catch(() => undefined);
      throw new InstallError('storage', e instanceof Error ? e.message : String(e));
    }
  }

  private persist(
    p: { id: string; repoId: number | null; name: string; version: string; apiVersion: string; lang: string; nsfw: boolean; sha256: string; path: string; iconUrl: string | null },
    sources: { key: string; name: string; lang: string; baseUrl?: string | null; supportsLatest?: boolean }[],
  ): void {
    this.o.db.transaction(() => {
      this.o.db.run(
        `INSERT INTO plugin (id, repoId, name, version, apiVersion, lang, nsfw, sha256, bundlePath, iconPath, enabled, installedAt, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'ok')
         ON CONFLICT(id) DO UPDATE SET repoId = excluded.repoId, name = excluded.name, version = excluded.version,
           apiVersion = excluded.apiVersion, lang = excluded.lang, nsfw = excluded.nsfw, sha256 = excluded.sha256,
           bundlePath = excluded.bundlePath, iconPath = excluded.iconPath, status = 'ok'`,
        [p.id, p.repoId, p.name, p.version, p.apiVersion, p.lang, p.nsfw ? 1 : 0, p.sha256, p.path, p.iconUrl, this.now()],
      );
      for (const s of sources) {
        this.o.db.run(
          `INSERT INTO source (id, pluginId, name, lang, baseUrl, supportsLatest) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET pluginId = excluded.pluginId, name = excluded.name, lang = excluded.lang,
             baseUrl = excluded.baseUrl, supportsLatest = excluded.supportsLatest`,
          [sourceIdOf(p.id, s.key), p.id, s.name, s.lang, s.baseUrl ?? null, s.supportsLatest ? 1 : 0],
        );
      }
      // Sources dropped by a new version become "missing" (data kept, DAT-02).
      const keep = sources.map((s) => sourceIdOf(p.id, s.key));
      for (const old of this.o.db.all<{ id: string }>('SELECT id FROM source WHERE pluginId = ?', [p.id])) {
        if (!keep.includes(old.id)) this.o.db.run('UPDATE source SET pluginId = NULL WHERE id = ?', [old.id]);
      }
    });
  }

  /** PLG-04/05: download, verify, load, then persist atomically. Nothing persists on failure. */
  private async installListing(l: PluginListing, repoId: number, previousVersion: string | null): Promise<void> {
    const reason = this.compatibility(l);
    if (reason === 'mihon_unavailable') throw new InstallError('unavailable', l.id);
    if (reason) throw new InstallError(reason === 'api_version' ? 'api_version' : 'host_version', `${l.id} ${l.apiVersion}`);
    if (l.mihon) {
      await this.installMihon({ ...l, mihon: l.mihon }, repoId);
      return;
    }

    let bytes: Uint8Array;
    try {
      bytes = await fetchLimited(this.o.fetch, l.bundleUrl, MAX_BUNDLE_BYTES);
    } catch (e) {
      throw new InstallError('download', e instanceof Error ? e.message : String(e));
    }
    if (sha256Bytes(bytes) !== l.sha256) throw new InstallError('hash', `${l.id}: sha256 mismatch`);
    const text = utf8Decode(bytes);

    let meta;
    try {
      const loaded = await this.o.host.createSandbox(l.id, text);
      meta = loaded.meta;
      loaded.sandbox.dispose();
    } catch (e) {
      throw new InstallError('load', e instanceof Error ? e.message : String(e));
    }
    if (meta.id !== l.id || meta.version !== l.version || meta.apiVersion !== l.apiVersion) {
      throw new InstallError('meta', `${l.id}: meta() does not match the repo index`);
    }

    const path = bundlePath(l.id, l.version);
    try {
      await this.o.bundles.write(path, text);
    } catch (e) {
      throw new InstallError('storage', e instanceof Error ? e.message : String(e));
    }

    try {
      this.persist(
        { id: l.id, repoId, name: l.name, version: l.version, apiVersion: l.apiVersion, lang: l.lang, nsfw: l.nsfw, sha256: l.sha256, path, iconUrl: l.iconUrl },
        meta.sources,
      );
    } catch (e) {
      await this.o.bundles.remove(versionDir(l.id, l.version)).catch(() => undefined);
      throw new InstallError('storage', e instanceof Error ? e.message : String(e));
    }

    this.o.host.disposePlugin(l.id);
    if (previousVersion && previousVersion !== l.version) {
      await this.o.bundles.remove(versionDir(l.id, previousVersion)).catch(() => undefined);
    }
  }

  /** Deletes a plugin's row; its sources stay as "missing" with their data (DAT-02). */
  private removeRow(pluginId: string): void {
    this.o.host.disposePlugin(pluginId);
    const sources = this.o.db.all<{ id: string }>('SELECT id FROM source WHERE pluginId = ?', [pluginId]).map((s) => s.id);
    this.o.db.transaction(() => {
      for (const id of sources) {
        this.o.host.deletePrefs(id);
        this.o.db.run('UPDATE source SET pluginId = NULL WHERE id = ?', [id]);
      }
      this.o.db.run('DELETE FROM plugin WHERE id = ?', [pluginId]);
    });
    sources.forEach((id) => this.o.host.clearPrefCache(id));
  }

  uninstall(pluginId: string): Promise<void> {
    return this.withBusy(pluginId, 'uninstalling', async () => {
      if (isMihonPluginId(pluginId)) {
        const row = this.o.db.get<{ bundlePath: string }>('SELECT bundlePath FROM plugin WHERE id = ?', [pluginId]);
        if (row?.bundlePath === SHARED_PATH) {
          // MHN-09: a shared extension is an app; Android asks the user, and the next
          // reconcile drops the row once it's gone (or keeps it if they cancelled).
          await this.o.mihon?.uninstall(pkgOf(pluginId));
          return;
        }
        this.removeRow(pluginId);
        await this.o.mihon?.uninstall(pkgOf(pluginId)).catch(() => undefined);
        return;
      }
      this.removeRow(pluginId);
      await this.o.bundles.remove(pluginDir(pluginId)).catch(() => undefined);
    });
  }

  setEnabled(pluginId: string, enabled: boolean): void {
    this.o.db.run('UPDATE plugin SET enabled = ? WHERE id = ?', [enabled ? 1 : 0, pluginId]);
    if (!enabled) this.o.host.disposePlugin(pluginId);
    this.changed();
  }

  getLogs(pluginId: string): LogLine[] {
    return this.o.host.getLogs(pluginId);
  }

  // ---- preferences -------------------------------------------------------------

  private sourceInfo(sourceId: string) {
    const row = this.o.db.get<{ id: string; name: string; lang: string; baseUrl: string | null; supportsLatest: number; pluginId: string | null }>(
      'SELECT id, name, lang, baseUrl, supportsLatest, pluginId FROM source WHERE id = ?',
      [sourceId],
    );
    if (!row?.pluginId) throw new SourceError('SOURCE_MISSING', sourceId);
    return { id: row.id, name: row.name, lang: row.lang, baseUrl: row.baseUrl, supportsLatest: !!row.supportsLatest, pluginId: row.pluginId, nsfw: false };
  }

  async getPreferences(sourceId: string): Promise<PreferenceDef[]> {
    if (isMihonPluginId(this.sourceInfo(sourceId).pluginId)) return []; // MHN-07: not yet
    const defs = await this.o.host.source(this.sourceInfo(sourceId)).getPreferences();
    this.o.host.markSecretKeys(sourceId, defs.filter((d) => d.type === 'text' && d.secret).map((d) => d.key)); // NFR-18
    return defs;
  }

  getPreferenceValues(sourceId: string): Record<string, unknown> {
    return this.o.host.getPrefValues(sourceId);
  }

  setPreference(sourceId: string, key: string, value: unknown): void {
    this.o.host.setPref(sourceId, key, value);
    this.changed();
  }
}

/**
 * Repo and plugin management (docs/spec/04-plugin-system.md §1). Implements
 * the domain PluginService used by the Browse feature.
 */
import { MAX_INDEX_BYTES, normalizeRepoUrl, parseRepoIndex } from '../../domain/plugins/repoIndex';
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
  now?: () => number;
}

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
  private readonly now: () => number;

  constructor(private readonly o: PluginManagerOptions) {
    this.now = o.now ?? Date.now;
    this.markIncompatibleInstalled();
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
      const want = isApiSupported(p.apiVersion) ? (p.status === 'incompatible' ? 'ok' : p.status) : 'incompatible';
      if (want !== p.status) this.o.db.run('UPDATE plugin SET status = ? WHERE id = ?', [want, p.id]);
    }
  }

  // ---- repos -----------------------------------------------------------------

  private async fetchIndex(url: string): Promise<RepoIndex> {
    const bytes = await fetchLimited(this.o.fetch, url, MAX_INDEX_BYTES);
    return parseRepoIndex(utf8Decode(bytes), url);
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
    return { id: r.lastInsertRowId, url, name: index.name, lastFetchedAt: this.now(), lastError: null };
  }

  /** Removing a repo keeps its installed plugins; they stop getting updates. */
  removeRepo(repoId: number): void {
    this.o.db.run('DELETE FROM repo WHERE id = ?', [repoId]);
    delete this.repoErrors[repoId];
    this.changed();
  }

  async refreshRepos(force = false): Promise<void> {
    const staleBefore = this.now() - this.o.refreshHours() * 3600_000;
    const due = this.repos().filter((r) => force || r.lastFetchedAt < staleBefore || !r.indexJson);
    if (due.length === 0) return;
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

  /** PLG-04/05: download, verify, load, then persist atomically. Nothing persists on failure. */
  private async installListing(l: PluginListing, repoId: number, previousVersion: string | null): Promise<void> {
    const reason = this.compatibility(l);
    if (reason) throw new InstallError(reason === 'api_version' ? 'api_version' : 'host_version', `${l.id} ${l.apiVersion}`);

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
      this.o.db.transaction(() => {
        this.o.db.run(
          `INSERT INTO plugin (id, repoId, name, version, apiVersion, lang, nsfw, sha256, bundlePath, iconPath, enabled, installedAt, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'ok')
           ON CONFLICT(id) DO UPDATE SET repoId = excluded.repoId, name = excluded.name, version = excluded.version,
             apiVersion = excluded.apiVersion, lang = excluded.lang, nsfw = excluded.nsfw, sha256 = excluded.sha256,
             bundlePath = excluded.bundlePath, iconPath = excluded.iconPath, status = 'ok'`,
          [l.id, repoId, l.name, l.version, l.apiVersion, l.lang, l.nsfw ? 1 : 0, l.sha256, path, l.iconUrl, this.now()],
        );
        for (const s of meta.sources) {
          this.o.db.run(
            `INSERT INTO source (id, pluginId, name, lang, baseUrl, supportsLatest) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET pluginId = excluded.pluginId, name = excluded.name, lang = excluded.lang,
               baseUrl = excluded.baseUrl, supportsLatest = excluded.supportsLatest`,
            [sourceIdOf(l.id, s.key), l.id, s.name, s.lang, s.baseUrl ?? null, s.supportsLatest ? 1 : 0],
          );
        }
        // Sources dropped by a new version become "missing" (data kept, DAT-02).
        const keep = meta.sources.map((s) => sourceIdOf(l.id, s.key));
        for (const old of this.o.db.all<{ id: string }>('SELECT id FROM source WHERE pluginId = ?', [l.id])) {
          if (!keep.includes(old.id)) this.o.db.run('UPDATE source SET pluginId = NULL WHERE id = ?', [old.id]);
        }
      });
    } catch (e) {
      await this.o.bundles.remove(versionDir(l.id, l.version)).catch(() => undefined);
      throw new InstallError('storage', e instanceof Error ? e.message : String(e));
    }

    this.o.host.disposePlugin(l.id);
    if (previousVersion && previousVersion !== l.version) {
      await this.o.bundles.remove(versionDir(l.id, previousVersion)).catch(() => undefined);
    }
  }

  uninstall(pluginId: string): Promise<void> {
    return this.withBusy(pluginId, 'uninstalling', async () => {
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

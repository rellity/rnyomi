/** In-memory PluginService for feature tests. Records calls; state is plain data. */
import type { PreferenceDef } from '../../sources/types';
import type { InstalledPlugin, LogLine, PluginCatalog, PluginListing, PluginService, RepoEntry } from '../types';

export function listing(id: string, over: Partial<PluginListing> = {}): PluginListing {
  return {
    id,
    name: id.split('.').pop()!.replace(/^\w/, (c) => c.toUpperCase()),
    version: '1.0.0',
    apiVersion: '1.0.0',
    lang: 'en',
    nsfw: false,
    bundleUrl: `https://repo.test/${id}.js`,
    iconUrl: null,
    sha256: '0'.repeat(64),
    sources: [{ key: 'en', name: id, lang: 'en' }],
    minHostVersion: null,
    ...over,
  };
}

export function installed(id: string, over: Partial<InstalledPlugin> = {}): InstalledPlugin {
  return {
    id,
    repoId: 1,
    name: id.split('.').pop()!.replace(/^\w/, (c) => c.toUpperCase()),
    version: '1.0.0',
    apiVersion: '1.0.0',
    lang: 'en',
    nsfw: false,
    enabled: true,
    status: 'ok',
    installedAt: 0,
    iconUrl: null,
    sourceIds: [`${id}/en`],
    ...over,
  };
}

export class FakePluginService implements PluginService {
  calls: [string, ...unknown[]][] = [];
  catalog: PluginCatalog = { repos: [], rows: [], busy: {}, refreshing: false, repoErrors: {} };
  logs: LogLine[] = [];
  prefs: PreferenceDef[] = [];
  prefValues: Record<string, unknown> = {};
  /** Next error thrown by addRepo/install/update/uninstall, if set. */
  failWith: unknown = null;
  private listeners = new Set<() => void>();

  set(catalog: Partial<PluginCatalog>): void {
    this.catalog = { ...this.catalog, ...catalog };
    this.listeners.forEach((l) => l());
  }

  private async act(name: string, ...args: unknown[]): Promise<void> {
    this.calls.push([name, ...args]);
    if (this.failWith) {
      const e = this.failWith;
      this.failWith = null;
      throw e;
    }
  }

  getCatalog = () => this.catalog;
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  addRepo = async (url: string): Promise<RepoEntry> => {
    await this.act('addRepo', url);
    const repo = { id: this.catalog.repos.length + 1, url, name: 'Repo', lastFetchedAt: 0, lastError: null };
    this.set({ repos: [...this.catalog.repos, repo] });
    return repo;
  };
  removeRepo = (id: number) => {
    this.calls.push(['removeRepo', id]);
    this.set({ repos: this.catalog.repos.filter((r) => r.id !== id) });
  };
  refreshRepos = (force?: boolean) => this.act('refreshRepos', force);
  install = (id: string) => this.act('install', id);
  update = (id: string) => this.act('update', id);
  uninstall = (id: string) => this.act('uninstall', id);
  trust = (id: string) => this.act('trust', id);
  setEnabled = (id: string, enabled: boolean) => {
    this.calls.push(['setEnabled', id, enabled]);
  };
  getLogs = () => this.logs;
  getPreferences = async () => this.prefs;
  getPreferenceValues = () => this.prefValues;
  setPreference = (sourceId: string, key: string, value: unknown) => {
    this.calls.push(['setPreference', sourceId, key, value]);
    this.prefValues = { ...this.prefValues, [key]: value };
  };
}

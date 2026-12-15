import type { PreferenceDef } from '../sources/types';

/** One entry of a repo index (docs/spec/04-plugin-system.md §1.1), URLs resolved. */
export interface PluginListing {
  id: string;
  name: string;
  version: string;
  apiVersion: string;
  lang: string;
  nsfw: boolean;
  bundleUrl: string;
  iconUrl: string | null;
  sha256: string;
  sources: { key: string; name: string; lang: string }[];
  minHostVersion: string | null;
  /** Set for Mihon extension APKs (MHN-01); `sha256` then holds the repo's signing-key fingerprint. */
  mihon?: MihonListing;
}

export interface MihonListing {
  pkg: string;
  versionCode: number;
  signingKey: string;
  contentWarning: 'safe' | 'mixed' | 'nsfw';
}

export interface RepoIndex {
  name: string;
  plugins: PluginListing[];
}

export interface RepoEntry {
  id: number;
  url: string;
  name: string;
  lastFetchedAt: number;
  lastError: string | null;
}

export type PluginStatus = 'ok' | 'incompatible' | 'load_failed';

export interface InstalledPlugin {
  id: string;
  repoId: number | null;
  name: string;
  version: string;
  apiVersion: string;
  lang: string;
  nsfw: boolean;
  enabled: boolean;
  status: PluginStatus;
  installedAt: number;
  iconUrl: string | null;
  sourceIds: string[];
}

export type PluginRowState =
  | { kind: 'installed'; plugin: InstalledPlugin; update: PluginListing | null; repoName: string | null }
  | { kind: 'available'; listing: PluginListing; repoId: number; repoName: string }
  | { kind: 'incompatible'; listing: PluginListing; repoName: string; reason: string };

export type BusyState = 'installing' | 'updating' | 'uninstalling';

export interface PluginCatalog {
  repos: RepoEntry[];
  rows: PluginRowState[];
  busy: Record<string, BusyState>;
  refreshing: boolean;
  /** Per-repo fetch errors from the last refresh, by repo id. */
  repoErrors: Record<number, string>;
}

export interface LogLine {
  at: number;
  level: 'debug' | 'info' | 'warn' | 'error';
  message: string;
}

/** Port for repo and plugin management, used by the Browse feature. */
export interface PluginService {
  getCatalog(): PluginCatalog;
  subscribe(listener: () => void): () => void;
  /** Validates and saves a repo (PLG-01/02). Throws RepoValidationError. */
  addRepo(url: string): Promise<RepoEntry>;
  removeRepo(repoId: number): void;
  /** Refetches every repo, or only stale ones unless `force`. */
  refreshRepos(force?: boolean): Promise<void>;
  install(pluginId: string): Promise<void>;
  update(pluginId: string): Promise<void>;
  uninstall(pluginId: string): Promise<void>;
  setEnabled(pluginId: string, enabled: boolean): void;
  getLogs(pluginId: string): LogLine[];
  getPreferences(sourceId: string): Promise<PreferenceDef[]>;
  getPreferenceValues(sourceId: string): Record<string, unknown>;
  /**
   * Saves a value. Mihon extensions answer asynchronously and may refuse a value
   * (their change listener); read getPreferenceValues again once it settles.
   */
  setPreference(sourceId: string, key: string, value: unknown): void | Promise<boolean>;
}

export class RepoValidationError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join('\n'));
    this.name = 'RepoValidationError';
  }
}

export class InstallError extends Error {
  constructor(
    readonly reason: 'download' | 'hash' | 'api_version' | 'load' | 'meta' | 'storage' | 'not_found' | 'host_version' | 'signature' | 'unavailable',
    message: string,
  ) {
    super(message);
    this.name = 'InstallError';
  }
}

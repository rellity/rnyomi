/** Data-layer SourceGateway: resolves sourceIds to plugin sources and the local source (ARC-02). */
import { SourceError } from '../../domain/sources/errors';
import type { SourceEntry, SourceGateway } from '../../domain/sources/SourceGateway';
import type { Source } from '../../domain/sources/types';
import type { Database } from '../db/driver';
import type { PluginHost } from '../plugins/PluginHost';
import { isMihonPluginId } from '../../domain/plugins/mihonIndex';
import type { RnyomiMihonModule } from '../mihon/MihonNative';
import { MihonSource } from '../mihon/MihonSource';

interface Row {
  id: string;
  name: string;
  lang: string;
  baseUrl: string | null;
  supportsLatest: number;
  pluginId: string | null;
  pinned: number;
  lastUsedAt: number;
  nsfw: number | null;
  enabled: number | null;
  status: string | null;
  iconPath: string | null;
}

export class SourceGatewayImpl implements SourceGateway {
  private listeners = new Set<() => void>();
  private cache: SourceEntry[] | null = null;
  private local: Source | null = null;
  private mihonSources = new Map<string, MihonSource>();

  constructor(
    private readonly db: Database,
    private readonly host: PluginHost,
    /** Fires when plugins are installed, removed or toggled. */
    pluginChanges: (cb: () => void) => () => void,
    private readonly now: () => number = Date.now,
    /** Native host for Mihon extension sources (MHN-03). */
    private readonly mihon: () => RnyomiMihonModule | null = () => null,
  ) {
    pluginChanges(() => this.changed());
  }

  /** Registers the local source (it is reached through the same interface as plugins, ARC-02). */
  setLocalSource(source: Source): void {
    this.local = source;
    this.changed();
  }

  private changed(): void {
    this.cache = null;
    this.mihonSources.clear();
    this.listeners.forEach((l) => l());
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  list(): SourceEntry[] {
    this.cache ??= this.db
      .all<Row>(
        `SELECT s.id, s.name, s.lang, s.baseUrl, s.supportsLatest, s.pluginId, s.pinned, s.lastUsedAt,
           p.nsfw, p.enabled, p.status, p.iconPath
         FROM source s LEFT JOIN plugin p ON p.id = s.pluginId ORDER BY s.name COLLATE NOCASE`,
      )
      .map((r) => ({
        id: r.id,
        name: r.name,
        lang: r.lang,
        baseUrl: r.baseUrl,
        supportsLatest: !!r.supportsLatest,
        pluginId: r.pluginId,
        nsfw: !!r.nsfw,
        pinned: !!r.pinned,
        lastUsedAt: r.lastUsedAt,
        available: r.id === 'local' ? this.local !== null : r.pluginId !== null && r.enabled === 1 && r.status === 'ok',
        iconUrl: r.iconPath ?? null,
      }));
    return this.cache;
  }

  info(sourceId: string): SourceEntry | null {
    return this.list().find((s) => s.id === sourceId) ?? null;
  }

  get(sourceId: string): Source {
    const e = this.info(sourceId);
    if (!e?.available) throw new SourceError('SOURCE_MISSING', sourceId);
    if (sourceId === 'local') return this.local!;
    if (isMihonPluginId(e.pluginId)) {
      const native = this.mihon();
      if (!native) throw new SourceError('SOURCE_MISSING', sourceId);
      let s = this.mihonSources.get(sourceId);
      if (!s) this.mihonSources.set(sourceId, (s = new MihonSource(native, e)));
      return s;
    }
    return this.host.source(e);
  }

  setPinned(sourceId: string, pinned: boolean): void {
    this.db.run('UPDATE source SET pinned = ? WHERE id = ?', [pinned ? 1 : 0, sourceId]);
    this.changed();
  }

  markUsed(sourceId: string): void {
    this.db.run('UPDATE source SET lastUsedAt = ? WHERE id = ?', [this.now(), sourceId]);
    this.changed();
  }
}

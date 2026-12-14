/**
 * ARC-02: the only way features reach a source. Resolves a sourceId to a
 * plugin source or the local source; features never see the plugin runtime.
 */
import type { Source, SourceInfo } from './types';

export interface SourceEntry extends SourceInfo {
  pinned: boolean;
  lastUsedAt: number;
  /** Plugin installed, enabled and compatible (BRW-01). */
  available: boolean;
  /** The plugin's icon (from its repo listing), if it has one. */
  iconUrl?: string | null;
}

export interface SourceGateway {
  /** Every known source, including missing ones (for library labels). */
  list(): SourceEntry[];
  /** Throws SourceError('SOURCE_MISSING') when the source cannot run. */
  get(sourceId: string): Source;
  info(sourceId: string): SourceEntry | null;
  setPinned(sourceId: string, pinned: boolean): void;
  markUsed(sourceId: string): void;
  subscribe(listener: () => void): () => void;
}

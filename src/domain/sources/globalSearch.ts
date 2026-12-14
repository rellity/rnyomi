/** Global search runner (browse.md): pinned first, at most 5 sources at a time, cancellable (BRW-06). */
import { toSourceError, type SourceError } from './errors';
import type { SourceEntry, SourceGateway } from './SourceGateway';
import type { MangaRef } from './types';

export type SourceSearchState =
  | { status: 'pending' }
  | { status: 'loading' }
  | { status: 'done'; items: MangaRef[] }
  | { status: 'error'; error: SourceError };

export const GLOBAL_SEARCH_CONCURRENCY = 5;
export const GLOBAL_SEARCH_PREVIEW = 10;

export function orderForGlobalSearch(list: readonly SourceEntry[]): SourceEntry[] {
  return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name));
}

/**
 * Runs `query` against `targets`, reporting each source's state. Resolves when
 * all finish or the signal aborts; results after abort are discarded.
 */
export async function runGlobalSearch(
  gateway: SourceGateway,
  targets: readonly SourceEntry[],
  query: string,
  signal: AbortSignal,
  onUpdate: (sourceId: string, state: SourceSearchState) => void,
  concurrency = GLOBAL_SEARCH_CONCURRENCY,
): Promise<void> {
  const queue = orderForGlobalSearch(targets);
  queue.forEach((s) => onUpdate(s.id, { status: 'pending' }));
  let next = 0;
  const worker = async () => {
    while (next < queue.length && !signal.aborted) {
      const s = queue[next++]!;
      onUpdate(s.id, { status: 'loading' });
      try {
        const r = await gateway.get(s.id).search(query, 1, [], { signal });
        if (signal.aborted) return;
        onUpdate(s.id, { status: 'done', items: r.items.slice(0, GLOBAL_SEARCH_PREVIEW) });
      } catch (e) {
        if (signal.aborted) return;
        onUpdate(s.id, { status: 'error', error: toSourceError(e) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
}

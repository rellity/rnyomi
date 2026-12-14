import { useCallback, useEffect, useRef, useState } from 'react';

import { toSourceError, type SourceError } from '../../domain/sources/errors';
import type { MangaRef, PagedResult } from '../../domain/sources/types';

export type PagedState =
  | { status: 'loading' }
  | { status: 'error'; error: SourceError }
  | { status: 'ready'; items: MangaRef[]; hasNextPage: boolean; loadingMore: boolean; pageError: SourceError | null };

/**
 * Infinite paging over a source call (BRW-03). Changing `key` resets to page 1
 * and aborts in-flight calls so stale results never appear (BRW-05/06).
 * State is tagged with the key it belongs to, so a new key renders as loading
 * without a synchronous reset.
 */
export function usePagedResults(key: string, fetchPage: (page: number, signal: AbortSignal) => Promise<PagedResult<MangaRef>>) {
  const [tagged, setTagged] = useState<{ key: string; state: PagedState }>({ key, state: { status: 'loading' } });
  const state: PagedState = tagged.key === key ? tagged.state : { status: 'loading' };
  const page = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const fetchRef = useRef(fetchPage);
  const stateRef = useRef(state);
  const keyRef = useRef(key);
  useEffect(() => {
    fetchRef.current = fetchPage;
    stateRef.current = state;
    keyRef.current = key;
  });

  const load = useCallback((forKey: string, reset: boolean) => {
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    const next = reset ? 1 : page.current + 1;
    fetchRef.current(next, ac.signal).then(
      (r) => {
        if (ac.signal.aborted) return;
        page.current = next;
        setTagged((t) => {
          const prev = !reset && t.key === forKey && t.state.status === 'ready' ? t.state.items : [];
          const seen = new Set(prev.map((i) => i.url));
          const fresh = r.items.filter((i) => !seen.has(i.url) && (seen.add(i.url), true));
          return { key: forKey, state: { status: 'ready', items: [...prev, ...fresh], hasNextPage: r.hasNextPage, loadingMore: false, pageError: null } };
        });
      },
      (e: unknown) => {
        if (ac.signal.aborted) return;
        const error = toSourceError(e);
        setTagged((t) =>
          !reset && t.key === forKey && t.state.status === 'ready'
            ? { key: forKey, state: { ...t.state, loadingMore: false, pageError: error } }
            : { key: forKey, state: { status: 'error', error } },
        );
      },
    );
  }, []);

  useEffect(() => {
    load(key, true);
    return () => controller.current?.abort();
  }, [key, load]);

  const loadMore = useCallback(() => {
    const s = stateRef.current;
    if (s.status !== 'ready' || !s.hasNextPage || s.loadingMore || s.pageError) return;
    setTagged({ key: keyRef.current, state: { ...s, loadingMore: true } });
    load(keyRef.current, false);
  }, [load]);

  const reload = useCallback(() => {
    setTagged({ key: keyRef.current, state: { status: 'loading' } });
    load(keyRef.current, true);
  }, [load]);

  const retryPage = useCallback(() => {
    const s = stateRef.current;
    if (s.status === 'ready') setTagged({ key: keyRef.current, state: { ...s, loadingMore: true, pageError: null } });
    load(keyRef.current, false);
  }, [load]);

  return { state, reload, loadMore, retryPage };
}

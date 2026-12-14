import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { Chapter, Series } from '../../domain/library/types';
import { useServices, useSetting, useStoreVersion } from '../shared/services';

export type RefreshState = { status: 'idle' } | { status: 'refreshing' } | { status: 'error'; error: unknown };

/** Stored series + chapters, kept live, with DET-03 auto-refresh. */
export function useSeriesDetails(mangaId: number, fromLibrary: boolean, onNewChapters: (n: number) => void) {
  const { library, series } = useServices();
  const [autoHours] = useSetting('details.autoRefreshHours');
  const version = useStoreVersion(library);
  const data = useMemo((): { series: Series | null; chapters: Chapter[] } => {
    void version;
    return { series: library.getSeries(mangaId), chapters: library.getChapters(mangaId) };
  }, [library, mangaId, version]);
  // DET-03: decided once, when the screen opens.
  const [auto] = useState(() => {
    const s = library.getSeries(mangaId);
    return !!s && series.needsAutoRefresh(s, library.getChapters(mangaId).length, fromLibrary, autoHours);
  });
  const [refresh, setRefresh] = useState<RefreshState>(auto ? { status: 'refreshing' } : { status: 'idle' });
  const controller = useRef<AbortController | null>(null);
  const notify = useRef(onNewChapters);
  useEffect(() => {
    notify.current = onNewChapters;
  });

  const start = useCallback(() => {
    controller.current?.abort();
    const ac = new AbortController();
    controller.current = ac;
    series.refresh(mangaId, ac.signal).then(
      (r) => {
        if (ac.signal.aborted) return;
        setRefresh({ status: 'idle' });
        if (r.added.length && r.updated + r.removed > 0) notify.current(r.added.length);
      },
      (error: unknown) => !ac.signal.aborted && setRefresh({ status: 'error', error }),
    );
  }, [series, mangaId]);

  const run = useCallback(() => {
    setRefresh({ status: 'refreshing' });
    start();
  }, [start]);

  useEffect(() => {
    if (auto) start();
  }, [auto, start]);

  useEffect(() => () => controller.current?.abort(), []);

  return { ...data, refresh, run };
}

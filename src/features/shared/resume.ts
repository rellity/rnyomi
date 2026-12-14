import { useCallback } from 'react';

import { resumeState } from '../../domain/library/chapters';
import type { Chapter } from '../../domain/library/types';
import { resumeTarget } from '../../domain/reader/rules';
import { useServices } from './services';

/**
 * RDR-20 / HIS-02: the chapter "Continue reading" or *Resume* should open.
 * With `fromChapterId` (history), that chapter if unread, else the next one.
 */
export function useResumeChapter() {
  const { library, settings } = useServices();
  return useCallback(
    (mangaId: number, fromChapterId?: number): Chapter | null => {
      const chapters = library.getChapters(mangaId);
      if (fromChapterId === undefined) {
        const r = resumeState(chapters);
        return r.kind === 'none' ? null : r.chapter;
      }
      const series = library.getSeries(mangaId);
      return resumeTarget(chapters, fromChapterId, {
        skipRead: settings.get('reader.skipRead'),
        skipFiltered: settings.get('reader.skipFiltered'),
        filter: series?.chapterFilter ?? settings.get('details.chapterFilter'),
      });
    },
    [library, settings],
  );
}

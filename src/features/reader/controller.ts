import { ReaderController } from '../../domain/reader/ReaderController';
import type { Services } from '../shared/services';

/** Builds the controller for one reader instance from the app services. */
export function createReaderController(s: Pick<Services, 'library' | 'settings' | 'reader'>): ReaderController {
  return new ReaderController({
    library: s.library,
    loader: s.reader.loader,
    tracker: s.reader.tracker(),
    settings: {
      defaultMode: () => s.settings.get('reader.defaultMode'),
      preloadCount: () => s.settings.get('reader.preloadCount'),
      skipRead: () => s.settings.get('reader.skipRead'),
      skipFiltered: () => s.settings.get('reader.skipFiltered'),
      defaultFilter: () => s.settings.get('details.chapterFilter'),
    },
  });
}

import init from './0001_init';
import repoIndexCache from './0002_repo_index_cache';
import mangaLastOpened from './0003_manga_last_opened';
import mangaCoverLocal from './0004_manga_cover_local';
import readTime from './0005_read_time';
import defaultPluginRepo from './0006_default_plugin_repo';
import mangaStitch from './0007_manga_stitch';
import chapterDateFetchedIndex from './0008_chapter_date_fetched_index';
import categories from './0009_categories';
import translation from './0010_translation';

export interface Migration {
  /** Schema version this migration produces. Must be contiguous from 1. */
  version: number;
  name: string;
  sql: string;
}

/**
 * Forward-only migrations, in order (DAT-08). To add one, create
 * `NNNN_description.ts` exporting its SQL as the default export and append it
 * here. Never edit a migration that has shipped.
 */
export const migrations: readonly Migration[] = [
  { version: 1, name: 'init', sql: init },
  { version: 2, name: 'repo_index_cache', sql: repoIndexCache },
  { version: 3, name: 'manga_last_opened', sql: mangaLastOpened },
  { version: 4, name: 'manga_cover_local', sql: mangaCoverLocal },
  { version: 5, name: 'read_time', sql: readTime },
  { version: 6, name: 'default_plugin_repo', sql: defaultPluginRepo },
  { version: 7, name: 'manga_stitch', sql: mangaStitch },
  { version: 8, name: 'chapter_date_fetched_index', sql: chapterDateFetchedIndex },
  { version: 9, name: 'categories', sql: categories },
  { version: 10, name: 'translation', sql: translation },
];

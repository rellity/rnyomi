import type { TriState } from '../settings/registry';
import type { LibraryFilterKey } from './types';

export const allIgnoreFilter = (): Record<LibraryFilterKey, TriState> => ({
  downloaded: 'ignore',
  unread: 'ignore',
  started: 'ignore',
  bookmarked: 'ignore',
  completed: 'ignore',
});

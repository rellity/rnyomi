import init from './0001_init';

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
export const migrations: readonly Migration[] = [{ version: 1, name: 'init', sql: init }];

import { Database, type RawSqlDriver } from './driver';
import { migrate } from './migrate';
import { migrations as allMigrations, type Migration } from './migrations';

export const DB_NAME = 'rnyomi.db';

/**
 * Applies connection settings (DAT-01) and runs pending migrations (DAT-08).
 * Throws MigrationError on failure; the caller shows the recovery screen.
 */
export function initDatabase(
  raw: RawSqlDriver,
  migrations: readonly Migration[] = allMigrations,
): Database {
  raw.exec('PRAGMA journal_mode = WAL');
  raw.exec('PRAGMA foreign_keys = ON');
  const db = new Database(raw);
  migrate(db, migrations);
  return db;
}

/** Folds the WAL into the main file so a plain file copy is a complete backup. */
export function checkpoint(raw: RawSqlDriver): void {
  raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
}

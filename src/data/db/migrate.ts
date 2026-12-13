import type { Database } from './driver';
import type { Migration } from './migrations';

export class MigrationError extends Error {
  constructor(
    message: string,
    readonly fromVersion: number,
    readonly failedVersion: number | null,
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'MigrationError';
  }
}

export function getSchemaVersion(db: Database): number {
  db.exec('CREATE TABLE IF NOT EXISTS schema_meta (version INTEGER NOT NULL)');
  const row = db.get<{ version: number }>('SELECT version FROM schema_meta LIMIT 1');
  return row?.version ?? 0;
}

/**
 * Applies every pending migration inside ONE transaction (DAT-08). If any
 * migration fails, the whole batch is rolled back and the database is left
 * exactly as it was. A database newer than this build is refused untouched.
 *
 * @returns the schema version after migrating.
 */
export function migrate(db: Database, migrations: readonly Migration[]): number {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) {
      throw new Error(`Migrations must be contiguous from 1; got ${m.version} at position ${i}`);
    }
  });

  const current = getSchemaVersion(db);
  const latest = migrations.length;

  if (current > latest) {
    throw new MigrationError(
      `Database schema v${current} is newer than this app supports (v${latest}).`,
      current,
      null,
    );
  }

  const pending = migrations.slice(current);
  if (pending.length === 0) return current;

  let applying: Migration | null = null;
  try {
    db.transaction(() => {
      for (const m of pending) {
        applying = m;
        db.exec(m.sql);
      }
      db.run('DELETE FROM schema_meta');
      db.run('INSERT INTO schema_meta (version) VALUES (?)', [latest]);
    });
  } catch (cause) {
    const failed = applying as Migration | null;
    throw new MigrationError(
      `Migration ${failed ? `${failed.version} (${failed.name})` : ''} failed: ${String(
        cause instanceof Error ? cause.message : cause,
      )}`,
      current,
      failed?.version ?? null,
      cause,
    );
  }
  return latest;
}

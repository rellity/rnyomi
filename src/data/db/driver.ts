/**
 * Minimal synchronous SQLite surface used by the data layer.
 *
 * The app adapts expo-sqlite to it (expoDriver.ts); unit tests adapt Node's
 * built-in `node:sqlite` (testing/nodeDriver.ts). Keeping this interface tiny
 * lets migrations, settings and repositories be tested without a device.
 */
export type SqlParam = string | number | null | Uint8Array;

export interface RunResult {
  changes: number;
  lastInsertRowId: number;
}

export interface RawSqlDriver {
  /** Executes one or more statements without parameters. */
  exec(sql: string): void;
  run(sql: string, params?: readonly SqlParam[]): RunResult;
  all<T>(sql: string, params?: readonly SqlParam[]): T[];
  get<T>(sql: string, params?: readonly SqlParam[]): T | undefined;
  close(): void;
  /** Absolute path of the database file, if it lives on disk. */
  readonly path: string | null;
}

/**
 * Database handle used everywhere above the driver. Adds nestable transactions
 * (DAT-01): the outermost call uses BEGIN/COMMIT, inner calls use savepoints,
 * and any thrown error rolls back to the matching level and re-throws.
 */
export class Database {
  private depth = 0;

  constructor(readonly raw: RawSqlDriver) {}

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  run(sql: string, params?: readonly SqlParam[]): RunResult {
    return this.raw.run(sql, params);
  }

  all<T>(sql: string, params?: readonly SqlParam[]): T[] {
    return this.raw.all<T>(sql, params);
  }

  get<T>(sql: string, params?: readonly SqlParam[]): T | undefined {
    return this.raw.get<T>(sql, params);
  }

  get inTransaction(): boolean {
    return this.depth > 0;
  }

  transaction<T>(fn: () => T): T {
    const savepoint = `sp_${this.depth}`;
    this.raw.exec(this.depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${savepoint}`);
    this.depth += 1;
    try {
      const result = fn();
      this.depth -= 1;
      this.raw.exec(this.depth === 0 ? 'COMMIT' : `RELEASE ${savepoint}`);
      return result;
    } catch (error) {
      this.depth -= 1;
      if (this.depth === 0) {
        this.raw.exec('ROLLBACK');
      } else {
        this.raw.exec(`ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
      }
      throw error;
    }
  }

  close(): void {
    this.raw.close();
  }
}

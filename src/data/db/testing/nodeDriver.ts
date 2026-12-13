// Test-only adapter over Node's built-in SQLite. Never import from app code.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import type { RawSqlDriver, SqlParam } from '../driver';

const bind = (params?: readonly SqlParam[]): SQLInputValue[] => (params ? [...params] : []);

/** Opens `path` (default: in-memory) as a RawSqlDriver. */
export function openNodeDriver(path = ':memory:'): RawSqlDriver {
  const db = new DatabaseSync(path);
  return {
    path: path === ':memory:' ? null : path,
    exec: (sql) => db.exec(sql),
    run: (sql, params) => {
      const r = db.prepare(sql).run(...bind(params));
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    all: <T>(sql: string, params?: readonly SqlParam[]) =>
      db.prepare(sql).all(...bind(params)) as T[],
    get: <T>(sql: string, params?: readonly SqlParam[]) =>
      db.prepare(sql).get(...bind(params)) as T | undefined,
    close: () => db.close(),
  };
}

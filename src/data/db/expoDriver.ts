import { openDatabaseSync, type SQLiteBindValue } from 'expo-sqlite';

import type { RawSqlDriver, SqlParam } from './driver';

const bind = (params?: readonly SqlParam[]): SQLiteBindValue[] => (params ? [...params] : []);

/** Opens (creating if needed) a database in expo-sqlite's default directory. */
export function openExpoDriver(name: string): RawSqlDriver {
  const db = openDatabaseSync(name, { enableChangeListener: true });
  return {
    path: db.databasePath,
    exec: (sql) => db.execSync(sql),
    run: (sql, params) => {
      const r = db.runSync(sql, bind(params));
      return { changes: r.changes, lastInsertRowId: r.lastInsertRowId };
    },
    all: <T>(sql: string, params?: readonly SqlParam[]) => db.getAllSync<T>(sql, bind(params)),
    get: <T>(sql: string, params?: readonly SqlParam[]) =>
      db.getFirstSync<T>(sql, bind(params)) ?? undefined,
    close: () => db.closeSync(),
  };
}

/**
 * @jest-environment node
 */
import { getTableConfig } from 'drizzle-orm/sqlite-core';

import { initDatabase } from '../openDatabase';
import { allTables } from '../schema';
import { openNodeDriver } from '../testing/nodeDriver';

interface ColumnInfo {
  name: string;
  notnull: number;
  pk: number;
}

describe('Drizzle schema matches the SQL migrations', () => {
  const db = initDatabase(openNodeDriver());

  it.each(Object.entries(allTables))('%s has the same columns, nullability and keys', (name, table) => {
    const sqlColumns = db.all<ColumnInfo>(`PRAGMA table_info(${name})`);
    const config = getTableConfig(table);
    expect(config.name).toBe(name);

    const drizzleCols = config.columns
      .map((c) => ({ name: c.name, notNull: c.notNull || c.primary }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const sqlCols = sqlColumns
      .map((c) => ({ name: c.name, notNull: c.notnull === 1 || c.pk > 0 }))
      .sort((a, b) => a.name.localeCompare(b.name));
    expect(drizzleCols).toEqual(sqlCols);

    const sqlPk = sqlColumns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    const drizzlePk = config.primaryKeys.length
      ? config.primaryKeys[0]!.columns.map((c) => c.name)
      : config.columns.filter((c) => c.primary).map((c) => c.name);
    expect(drizzlePk).toEqual(sqlPk);
  });

  it('covers every table created by the migrations', () => {
    const tables = db
      .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .map((r) => r.name)
      .filter((n) => n !== 'schema_meta')
      .sort();
    expect(Object.keys(allTables).sort()).toEqual(tables);
  });
});

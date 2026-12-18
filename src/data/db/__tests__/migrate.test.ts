/**
 * @jest-environment node
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MigrationError, getSchemaVersion, migrate } from '../migrate';
import { migrations } from '../migrations';
import { initDatabase } from '../openDatabase';
import { Database } from '../driver';
import { openNodeDriver } from '../testing/nodeDriver';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'rnyomi-db-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const tableNames = (db: Database) =>
  db
    .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .map((r) => r.name)
    .sort();

describe('@req DAT-01 connection settings and transactions', () => {
  it('opens in WAL mode with foreign keys enforced', () => {
    const db = initDatabase(openNodeDriver(join(dir, 'a.db')));
    expect(db.get<{ journal_mode: string }>('PRAGMA journal_mode')?.journal_mode).toBe('wal');
    expect(db.get<{ foreign_keys: number }>('PRAGMA foreign_keys')?.foreign_keys).toBe(1);
    expect(() =>
      db.run("INSERT INTO manga (sourceId, url, title) VALUES ('no-such-source', '/x', 'X')"),
    ).toThrow(/FOREIGN KEY/);
    db.close();
  });

  it('a bulk write that fails part-way leaves no partial rows', () => {
    const db = initDatabase(openNodeDriver());
    expect(() =>
      db.transaction(() => {
        for (let i = 0; i < 10; i++) {
          db.run('INSERT INTO repo (url, name) VALUES (?, ?)', [`https://r${i}.test`, `R${i}`]);
        }
        db.run('INSERT INTO repo (url, name) VALUES (?, ?)', ['https://r3.test', 'duplicate']);
      }),
    ).toThrow(/UNIQUE/);
    expect(db.get<{ n: number }>('SELECT COUNT(*) AS n FROM repo')?.n).toBe(0);
    expect(db.inTransaction).toBe(false);
  });

  it('nested transactions roll back only the inner part', () => {
    const db = initDatabase(openNodeDriver());
    db.transaction(() => {
      db.run("INSERT INTO repo (url, name) VALUES ('https://outer.test', 'outer')");
      expect(() =>
        db.transaction(() => {
          db.run("INSERT INTO repo (url, name) VALUES ('https://inner.test', 'inner')");
          throw new Error('boom');
        }),
      ).toThrow('boom');
    });
    expect(db.all<{ name: string }>('SELECT name FROM repo').map((r) => r.name)).toEqual(['outer']);
  });
});

describe('@req DAT-08 migrations', () => {
  it('migrates an empty database to the latest version with the v1 tables', () => {
    const db = initDatabase(openNodeDriver());
    expect(getSchemaVersion(db)).toBe(migrations.length);
    expect(tableNames(db)).toEqual(
      ['category', 'chapter', 'download', 'history', 'manga', 'manga_category', 'plugin', 'read_total', 'repo', 'schema_meta', 'setting', 'source', 'source_pref', 'translation_memory', 'translation_page'].sort(),
    );
    expect(db.get<{ id: string }>("SELECT id FROM source WHERE id = 'local'")?.id).toBe('local');
  });

  it('is idempotent on an up-to-date database', () => {
    const path = join(dir, 'b.db');
    initDatabase(openNodeDriver(path)).close();
    const db = initDatabase(openNodeDriver(path));
    expect(getSchemaVersion(db)).toBe(migrations.length);
    db.close();
  });

  it('a failing migration rolls back the whole batch and leaves the file unchanged', () => {
    const path = join(dir, 'c.db');
    initDatabase(openNodeDriver(path)).close();
    const before = readFileSync(path);

    const broken = [...migrations, { version: migrations.length + 1, name: 'broken', sql: 'CREATE TABLE ok_part (x); SELEC nonsense;' }];
    const raw = openNodeDriver(path);
    let error: unknown;
    try {
      initDatabase(raw, broken);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(MigrationError);
    expect((error as MigrationError).failedVersion).toBe(migrations.length + 1);
    expect((error as MigrationError).fromVersion).toBe(migrations.length);

    const db = new Database(raw);
    expect(tableNames(db)).not.toContain('ok_part');
    expect(getSchemaVersion(db)).toBe(migrations.length);
    raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    raw.close();
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it('refuses a database newer than the app without touching it', () => {
    const db = initDatabase(openNodeDriver());
    db.run('UPDATE schema_meta SET version = 99');
    expect(() => migrate(db, migrations)).toThrow(/newer than this app supports/);
    expect(getSchemaVersion(db)).toBe(99);
  });

  it('rejects non-contiguous migration lists', () => {
    const db = new Database(openNodeDriver());
    expect(() => migrate(db, [{ version: 2, name: 'gap', sql: '' }])).toThrow(/contiguous/);
  });
});

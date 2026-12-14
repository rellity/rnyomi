/**
 * @jest-environment node
 */
import { keysInSection, settingKeys, settingsRegistry } from '../../../domain/settings/registry';
import { SettingValidationError } from '../../../domain/settings/SettingsService';
import { initDatabase } from '../../db/openDatabase';
import { openNodeDriver } from '../../db/testing/nodeDriver';
import { SettingsStore } from '../SettingsStore';

const freshDb = () => initDatabase(openNodeDriver());

describe('@req SET-01 typed reads with defaults and validated writes', () => {
  it('returns the registry default for every unset key', () => {
    const store = new SettingsStore(freshDb());
    for (const key of settingKeys) expect(store.get(key)).toEqual(settingsRegistry[key].default);
  });

  it('persists values across store instances', () => {
    const db = freshDb();
    new SettingsStore(db).set('reader.preloadCount', 7);
    new SettingsStore(db).set('library.sort', { by: 'unreadCount', desc: true });
    const reopened = new SettingsStore(db);
    expect(reopened.get('reader.preloadCount')).toBe(7);
    expect(reopened.get('library.sort')).toEqual({ by: 'unreadCount', desc: true });
  });

  it.each([
    ['reader.preloadCount', 11],
    ['reader.preloadCount', 3.5],
    ['app.theme', 'sepia'],
    ['library.columnsPortrait', 1],
    ['app.pureBlackDark', 'yes'],
    ['library.sort', { by: 'nope', desc: false }],
    ['library.filter', { downloaded: 'include' }],
  ])('rejects %s = %j and keeps the old value', (key, value) => {
    const store = new SettingsStore(freshDb());
    const before = store.get(key as never);
    expect(() => store.set(key as never, value as never)).toThrow(SettingValidationError);
    expect(store.get(key as never)).toEqual(before);
  });

  it('ignores stored rows that are unknown, corrupt or no longer valid', () => {
    const db = freshDb();
    db.run(`INSERT INTO setting (key, value) VALUES ('gone.key', '1'), ('reader.preloadCount', '99'), ('app.theme', '"light"')`);
    const store = new SettingsStore(db);
    expect(store.get('reader.preloadCount')).toBe(5);
    expect(store.get('app.theme')).toBe('light');
  });
});

describe('@req SET-02 change notification', () => {
  it('notifies only subscribers of the changed key, synchronously', () => {
    const store = new SettingsStore(freshDb());
    const theme = jest.fn();
    const other = jest.fn();
    store.subscribe('app.theme', theme);
    const unsubscribe = store.subscribe('reader.background', other);
    store.set('app.theme', 'dark');
    expect(theme).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
    unsubscribe();
    store.set('reader.background', 'white');
    expect(other).not.toHaveBeenCalled();
  });
});

describe('@req SET-03 reset', () => {
  it('resetSection restores defaults for that section only', () => {
    const db = freshDb();
    const store = new SettingsStore(db);
    store.set('reader.preloadCount', 9);
    store.set('reader.background', 'gray');
    store.set('app.theme', 'dark');
    const listener = jest.fn();
    store.subscribe('reader.preloadCount', listener);

    store.resetSection('reader');

    expect(store.get('reader.preloadCount')).toBe(5);
    expect(store.get('reader.background')).toBe('black');
    expect(store.get('app.theme')).toBe('dark');
    expect(listener).toHaveBeenCalledTimes(1);
    const remaining = db.all<{ key: string }>('SELECT key FROM setting').map((r) => r.key);
    expect(remaining).toEqual(['app.theme']);
    expect(keysInSection('reader').every((k) => !remaining.includes(k))).toBe(true);
  });

  it('reset(key) removes a single value', () => {
    const store = new SettingsStore(freshDb());
    store.set('app.theme', 'dark');
    store.reset('app.theme');
    expect(store.get('app.theme')).toBe('system');
  });
});

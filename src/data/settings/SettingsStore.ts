import {
  isSettingKey,
  keysInSection,
  settingsRegistry,
  type SettingKey,
  type SettingSection,
  type SettingValue,
} from '../../domain/settings/registry';
import { SettingValidationError, type SettingsService } from '../../domain/settings/SettingsService';
import type { Database } from '../db/driver';

/**
 * SettingsService backed by the `setting` table. All values are loaded into
 * memory once, so reads are synchronous and cheap; writes go to SQLite first
 * and then update memory and notify subscribers.
 *
 * Stored values that are unknown or fail validation (for example after a
 * registry change) are ignored and the default is used.
 */
export class SettingsStore implements SettingsService {
  private readonly values = new Map<SettingKey, unknown>();
  private readonly listeners = new Map<SettingKey, Set<() => void>>();

  constructor(private readonly db: Database) {
    for (const row of db.all<{ key: string; value: string }>('SELECT key, value FROM setting')) {
      if (!isSettingKey(row.key)) continue;
      try {
        const parsed: unknown = JSON.parse(row.value);
        if (settingsRegistry[row.key].validate(parsed)) this.values.set(row.key, parsed);
      } catch {
        // Corrupt JSON: fall back to the default.
      }
    }
  }

  get<K extends SettingKey>(key: K): SettingValue<K> {
    return (this.values.has(key) ? this.values.get(key) : settingsRegistry[key].default) as SettingValue<K>;
  }

  set<K extends SettingKey>(key: K, value: SettingValue<K>): void {
    if (!isSettingKey(key) || !settingsRegistry[key].validate(value)) {
      throw new SettingValidationError(key, value);
    }
    this.db.run(
      'INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, JSON.stringify(value)],
    );
    this.values.set(key, value);
    this.notify(key);
  }

  reset(key: SettingKey): void {
    this.db.run('DELETE FROM setting WHERE key = ?', [key]);
    this.values.delete(key);
    this.notify(key);
  }

  resetSection(section: SettingSection): void {
    const keys = keysInSection(section);
    this.db.transaction(() => {
      for (const key of keys) this.db.run('DELETE FROM setting WHERE key = ?', [key]);
    });
    for (const key of keys) {
      if (this.values.delete(key)) this.notify(key);
    }
  }

  subscribe(key: SettingKey, listener: () => void): () => void {
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  private notify(key: SettingKey): void {
    this.listeners.get(key)?.forEach((l) => l());
  }
}

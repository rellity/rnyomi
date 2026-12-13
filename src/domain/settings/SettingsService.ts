import type { SettingKey, SettingSection, SettingValue } from './registry';

export class SettingValidationError extends Error {
  constructor(
    readonly key: string,
    readonly value: unknown,
  ) {
    super(`Invalid value for setting "${key}": ${JSON.stringify(value)}`);
    this.name = 'SettingValidationError';
  }
}

/** Port implemented by the data layer and consumed by features through context. */
export interface SettingsService {
  /** Stored value, or the registry default when unset (SET-01). */
  get<K extends SettingKey>(key: K): SettingValue<K>;
  /** Validates, persists and notifies subscribers synchronously (SET-02). Throws SettingValidationError. */
  set<K extends SettingKey>(key: K, value: SettingValue<K>): void;
  /** Removes the stored value so the default applies again. */
  reset(key: SettingKey): void;
  /** Removes every stored value in a section in one transaction (SET-03). */
  resetSection(section: SettingSection): void;
  /** Calls `listener` after `key` changes. Returns an unsubscribe function. */
  subscribe(key: SettingKey, listener: () => void): () => void;
}

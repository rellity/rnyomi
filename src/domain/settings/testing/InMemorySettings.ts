// Test double for feature and component tests (ARC-02). Never import from app code.
import { keysInSection, settingsRegistry, type SettingKey, type SettingSection, type SettingValue } from '../registry';
import { SettingValidationError, type SettingsService } from '../SettingsService';

export class InMemorySettings implements SettingsService {
  readonly values = new Map<SettingKey, unknown>();
  private readonly listeners = new Map<SettingKey, Set<() => void>>();

  get<K extends SettingKey>(key: K): SettingValue<K> {
    return (this.values.has(key) ? this.values.get(key) : settingsRegistry[key].default) as SettingValue<K>;
  }

  set<K extends SettingKey>(key: K, value: SettingValue<K>): void {
    if (!settingsRegistry[key].validate(value)) throw new SettingValidationError(key, value);
    this.values.set(key, value);
    this.notify(key);
  }

  reset(key: SettingKey): void {
    this.values.delete(key);
    this.notify(key);
  }

  resetSection(section: SettingSection): void {
    for (const key of keysInSection(section)) if (this.values.delete(key)) this.notify(key);
  }

  subscribe(key: SettingKey, listener: () => void): () => void {
    const set = this.listeners.get(key) ?? new Set();
    this.listeners.set(key, set);
    set.add(listener);
    return () => set.delete(listener);
  }

  private notify(key: SettingKey) {
    this.listeners.get(key)?.forEach((l) => l());
  }
}

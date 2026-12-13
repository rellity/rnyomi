import { createContext, useCallback, useContext, useSyncExternalStore, type ReactNode } from 'react';

import type { PluginService } from '../../domain/plugins/types';
import type { SettingKey, SettingValue } from '../../domain/settings/registry';
import type { SettingsService } from '../../domain/settings/SettingsService';

/**
 * Domain services made available to feature screens. The composition root
 * (src/app) builds concrete implementations from data/ and passes them in, so
 * features depend only on domain interfaces (ARC-01).
 */
export interface Services {
  settings: SettingsService;
  plugins: PluginService;
}

const ServicesContext = createContext<Services | null>(null);

export function ServicesProvider({ services, children }: { services: Services; children: ReactNode }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): Services {
  const services = useContext(ServicesContext);
  if (!services) throw new Error('useServices must be used inside <ServicesProvider>');
  return services;
}

/** Live value of one setting plus a setter. Re-renders synchronously on change (SET-02). */
export function useSetting<K extends SettingKey>(
  key: K,
): [SettingValue<K>, (value: SettingValue<K>) => void] {
  const { settings } = useServices();
  const subscribe = useCallback((cb: () => void) => settings.subscribe(key, cb), [settings, key]);
  const value = useSyncExternalStore(subscribe, () => settings.get(key));
  const setValue = useCallback((v: SettingValue<K>) => settings.set(key, v), [settings, key]);
  return [value, setValue];
}

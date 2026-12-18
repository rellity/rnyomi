import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';

import type { LogService } from '../../domain/logs/types';
import type { Downloader } from '../../domain/downloads/Downloader';
import type { DownloadRepository } from '../../domain/downloads/types';
import type { LocalSource } from '../../domain/local/LocalSource';
import type { LibraryRefresher } from '../../domain/library/LibraryRefresher';
import type { SeriesService } from '../../domain/library/SeriesService';
import type { LibraryRepository } from '../../domain/library/types';
import type { ProgressTracker } from '../../domain/reader/ProgressTracker';
import type { ReaderDevice } from '../../domain/reader/device';
import type { ChapterLoader, PageImage, PageTools } from '../../domain/reader/pages';
import type { PluginService } from '../../domain/plugins/types';
import type { AppLock, Authenticator } from '../../domain/security/appLock';
import type { ChallengeHostPort } from '../../domain/sources/challenge';
import type { TranslationFeature } from '../../domain/translate/feature';
import type { SourceGateway } from '../../domain/sources/SourceGateway';
import type { AppUpdater, Updates } from '../../domain/updates/updates';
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
  sources: SourceGateway;
  library: LibraryRepository;
  series: SeriesService;
  refresher: LibraryRefresher;
  downloads: Downloader;
  downloadQueue: DownloadRepository;
  local: LocalSource;
  reader: {
    loader: ChapterLoader;
    /** A progress tracker for one reader instance (RDR-11..13). */
    tracker: () => ProgressTracker;
    /** Native page operations (crop, automatic background, slices, share); null when unavailable. */
    tools?: PageTools | null;
  };
  /** Volume-key events and native helpers for the reader; absent in tests. */
  device?: ReaderDevice;
  /** System folder picker (SAF) for downloads.location and local.folders. */
  folders?: { pick(): Promise<string | null>; label(path: string): string };
  /** Settings → Logs (SET-04); absent where the native module isn't built in. */
  logs?: LogService;
  /** SET-07: app lock state and the device's screen lock; absent in some tests. */
  appLock?: AppLock;
  auth?: Authenticator;
  /** TRN: AI page translation, and reading a page image's bytes for it; absent in some tests. */
  translation?: { feature: TranslationFeature; readPageBytes(img: PageImage, signal?: AbortSignal): Promise<Uint8Array | null> };
  /** Hidden WebView jobs that clear plugin anti-bot challenges (PLG-21); absent in some tests. */
  challenges?: ChallengeHostPort;
  /** App update check against GitHub releases (SET-05); absent in some tests. */
  updates?: Updates;
  /** Downloads a release and opens the system installer (SET-06); absent in some tests. */
  updater?: AppUpdater;
  /** Background-work holder (DL-02, LIB-09); absent in some tests. */
  work?: { busy(): boolean; untilIdle(): Promise<void> };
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

/**
 * Re-render counter for stores whose queries return fresh objects. Bumps on
 * every change notification; use it as a memo dependency.
 */
export function useStoreVersion(store: { subscribe(cb: () => void): () => void }): number {
  const [version, setVersion] = useState(0);
  useEffect(() => store.subscribe(() => setVersion((v) => v + 1)), [store]);
  return version;
}

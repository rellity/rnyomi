import Constants from 'expo-constants';

import type { Database } from '../data/db/driver';
import { openExpoDriver } from '../data/db/expoDriver';
import { checkpoint, DB_NAME, initDatabase } from '../data/db/openDatabase';
import { ExpoBundleStore } from '../data/plugins/expoBundleStore';
import { HttpClient } from '../data/plugins/host/http';
import { PluginHost } from '../data/plugins/PluginHost';
import { PluginManager } from '../data/plugins/PluginManager';
import { LibraryStore } from '../data/library/LibraryStore';
import { SettingsStore } from '../data/settings/SettingsStore';
import { fetchBytesWith, PageImagePipeline } from '../data/reader/PageImagePipeline';
import { SourceGatewayImpl } from '../data/sources/SourceGatewayImpl';
import { LibraryRefresher } from '../domain/library/LibraryRefresher';
import { SeriesService } from '../domain/library/SeriesService';
import { ChapterLoader } from '../domain/reader/pages';
import { ProgressTracker } from '../domain/reader/ProgressTracker';
import type { Services } from '../features/shared/services';
import { i18n } from '../i18n';

export type BootResult =
  | { status: 'ready'; db: Database; services: Services }
  | { status: 'failed'; error: unknown; dbPath: string | null };

export const APP_VERSION: string = Constants.expoConfig?.version ?? '0.0.0';

/** Wires data-layer implementations to the domain interfaces features use. */
export function createServices(db: Database): Services {
  const settings = new SettingsStore(db);
  const bundles = new ExpoBundleStore();
  const http = new HttpClient({
    fetch: (...args) => fetch(...args),
    allowPrivateNetwork: __DEV__, // PLG-17: refused in release builds
    userAgent: () => settings.get('advanced.userAgent'),
  });
  const host = new PluginHost({ db, http, bundles, hostVersion: APP_VERSION, locale: () => i18n.language || 'en' });
  const plugins = new PluginManager({
    db,
    host,
    bundles,
    fetch: (...args) => fetch(...args),
    hostVersion: APP_VERSION,
    allowLocalHttp: __DEV__,
    refreshHours: () => settings.get('browse.repoRefreshHours'),
  });
  const sources = new SourceGatewayImpl(db, host, (cb) => plugins.subscribe(cb));
  const library = new LibraryStore(db);
  library.collectGarbage(); // DAT-04
  const series = new SeriesService({ library, sources });
  const refresher = new LibraryRefresher(series, () => settings.get('library.refresh.skipCompleted'));
  const reader = {
    loader: new ChapterLoader({ sources, images: new PageImagePipeline(sources, fetchBytesWith((...a) => fetch(...a))) }),
    tracker: () =>
      new ProgressTracker({
        library,
        incognito: () => settings.get('reader.incognito'),
        deleteAfterRead: () => settings.get('downloads.deleteAfterRead'),
      }),
  };
  return { settings, plugins, sources, library, series, refresher, reader };
}

/**
 * Composition root. Opens the database, runs migrations before any UI reads
 * data (DAT-08) and builds the services.
 */
export function boot(): BootResult {
  let raw: ReturnType<typeof openExpoDriver> | null = null;
  try {
    raw = openExpoDriver(DB_NAME);
    const db = initDatabase(raw);
    return { status: 'ready', db, services: createServices(db) };
  } catch (error) {
    const dbPath = raw?.path ?? null;
    if (raw) {
      try {
        checkpoint(raw); // so an exported copy includes everything committed so far
        raw.close();
      } catch {
        // Best effort: the recovery screen still works with the file as-is.
      }
    }
    return { status: 'failed', error, dbPath };
  }
}

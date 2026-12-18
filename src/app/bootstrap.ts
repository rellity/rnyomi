import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';

import type { LogService } from '../domain/logs/types';
import type { Database } from '../data/db/driver';
import { openExpoDriver } from '../data/db/expoDriver';
import { checkpoint, DB_NAME, initDatabase } from '../data/db/openDatabase';
import { ExpoBundleStore } from '../data/plugins/expoBundleStore';
import { HttpClient } from '../data/plugins/host/http';
import { ExpoSecretStore } from '../data/plugins/expoSecretStore';
import { PluginHost } from '../data/plugins/PluginHost';
import { PluginManager } from '../data/plugins/PluginManager';
import { LibraryStore } from '../data/library/LibraryStore';
import { SettingsStore } from '../data/settings/SettingsStore';
import { DownloadStore } from '../data/downloads/DownloadStore';
import { SourcePageFetcher } from '../data/downloads/SourcePageFetcher';
import { shareAsync } from 'expo-sharing';

import { ExpoReaderDevice } from '../data/native/ExpoReaderDevice';
import { appVisibility } from '../data/native/appVisibility';
import { localAuthenticator } from '../data/native/localAuthenticator';
import { pageImageBytes, translationFeature } from '../data/translate/translationFeature';
import { TranslationDbStore } from '../data/translate/TranslationDbStore';
import { NativeRefreshSchedule } from '../data/native/NativeRefreshSchedule';
import { NativeWorkPort } from '../data/native/NativeWorkPort';
import { keepScheduleInSync, runScheduledRefresh, type UpdateTexts } from '../domain/library/scheduledRefresh';
import { rnyomiNative } from '../data/native/RnyomiNative';
import { NativePageTools } from '../data/reader/PageTools';
import { NetworkMonitor } from '../data/net/NetworkMonitor';
import { coversDir, defaultRoot, ExpoFileSystem, pagesCacheDir } from '../data/files/expoFileSystem';
import { openSafTree, pickSafFolder } from '../data/files/expoSaf';
import { RoutingFileSystem, SafFileSystem, safLabel } from '../data/files/safFileSystem';
import { CoverStore } from '../data/library/CoverStore';
import { cachingFetchBytes } from '../data/reader/byteCache';
import { fetchBytesWith, PageImagePipeline, withFileUris, xhrFetchBytes } from '../data/reader/PageImagePipeline';
import { PageFileCache } from '../data/reader/pageFiles';
import { SourceGatewayImpl } from '../data/sources/SourceGatewayImpl';
import { expoApkInstaller } from '../data/updates/expoApkInstaller';
import { githubLatestRelease } from '../data/updates/githubReleases';
import { AppUpdater, UpdateService } from '../domain/updates/updates';
import { AppLock } from '../domain/security/appLock';
import { ChallengeBroker } from '../domain/sources/challenge';
import { effectiveUserAgent } from '../domain/sources/userAgent';
import { rnyomiMihon } from '../data/mihon/MihonNative';
import { aheadToQueue, newChaptersToQueue } from '../domain/downloads/automation';
import { Downloader } from '../domain/downloads/Downloader';
import { joinPath } from '../domain/files/FileSystem';
import { LibraryRefresher } from '../domain/library/LibraryRefresher';
import { LocalSource } from '../domain/local/LocalSource';
import { DEFAULT_REPO_URL } from '../domain/plugins/defaultRepo';
import { SeriesService } from '../domain/library/SeriesService';
import { ChapterLoader, type PageImage } from '../domain/reader/pages';
import { ProgressTracker } from '../domain/reader/ProgressTracker';
import { BackgroundWork, type WorkTexts } from '../domain/work/BackgroundWork';
import type { Services } from '../features/shared/services';
import { i18n } from '../i18n';

export type BootResult =
  | { status: 'ready'; db: Database; services: Services }
  | { status: 'failed'; error: unknown; dbPath: string | null };

export const APP_VERSION: string = Constants.expoConfig?.version ?? '0.0.0';

// LIB-11: the periodic background refresh and its "new chapters" notification.
const refreshSchedule = new NativeRefreshSchedule(() => i18n.t('updates.channel'));
const updateTexts: UpdateTexts = {
  title: (count) => i18n.t('updates.notify.title', { count }),
  series: (names, more) => (more > 0 ? i18n.t('updates.notify.more', { names: names.join(', '), count: more }) : names.join(', ')),
};

/** One scheduled refresh (the RnyomiScheduledRefresh headless task). */
export function scheduledRefresh(services: Services) {
  return runScheduledRefresh({ settings: services.settings, refresher: services.refresher, port: refreshSchedule, texts: updateTexts });
}

/** Wires data-layer implementations to the domain interfaces features use. */
export function createServices(db: Database): Services {
  const settings = new SettingsStore(db);
  const bundles = new ExpoBundleStore();
  const challenges = new ChallengeBroker();
  const http = new HttpClient({
    fetch: (...args) => fetch(...args),
    allowPrivateNetwork: __DEV__, // PLG-17: refused in release builds
    userAgent: () => effectiveUserAgent(settings.get('advanced.userAgent')),
    challenges, // PLG-21: solved in the app's hidden WebView while the UI is up
  });
  const secrets = new ExpoSecretStore();
  const host = new PluginHost({ db, http, bundles, hostVersion: APP_VERSION, locale: () => i18n.language || 'en', secrets });
  const plugins = new PluginManager({
    db,
    host,
    bundles,
    fetch: (...args) => fetch(...args),
    hostVersion: APP_VERSION,
    allowLocalHttp: __DEV__,
    refreshHours: () => settings.get('browse.repoRefreshHours'),
    mihon: rnyomiMihon(), // MHN-02: Mihon extension APKs
  });
  if (!settings.get('browse.defaultRepoAdded')) {
    plugins.addDefaultRepo(DEFAULT_REPO_URL, 'rnyomi'); // PLG-27, once
    settings.set('browse.defaultRepoAdded', true);
  }
  const sources = new SourceGatewayImpl(db, host, (cb) => plugins.subscribe(cb), Date.now, rnyomiMihon);
  const library = new LibraryStore(db);
  library.collectGarbage(); // DAT-04
  // App storage plus user-picked SAF folders (downloads.location, local.folders).
  const fs = new RoutingFileSystem(new ExpoFileSystem(), new SafFileSystem(openSafTree));
  // DL-04 reuse. file:// requests are pages a Mihon source already fetched natively (MHN-05).
  // XMLHttpRequest reports download progress, which RN's fetch does not (RDR-08).
  const network = typeof XMLHttpRequest === 'function' ? xhrFetchBytes(XMLHttpRequest) : fetchBytesWith((...a) => fetch(...a));
  const fetchBytes = cachingFetchBytes(withFileUris(fs, network));
  // RDR-08: pages downloaded ahead of the reader; left over from the last run otherwise.
  const pageFiles = new PageFileCache(fs, () => joinPath(pagesCacheDir(), 'reader'));
  void pageFiles.clear();
  const root = defaultRoot();
  const local = new LocalSource(fs, () => [joinPath(root, 'local'), ...settings.get('local.folders')]);
  sources.setLocalSource(local);
  const covers = new CoverStore({ fs, dir: coversDir, library, sources, fetchBytes });
  void covers.prune().catch(() => undefined); // DAT-10
  const series = new SeriesService({ library, sources, covers });
  const net = new NetworkMonitor();
  const downloadQueue = new DownloadStore(db);
  downloadQueue.subscribe(() => library.notifyChanged()); // downloaded flags and counts
  const downloads = new Downloader({
    repo: downloadQueue,
    library,
    sources,
    fetcher: new SourcePageFetcher(sources, fetchBytes),
    fs,
    root: () => {
      const loc = settings.get('downloads.location');
      return joinPath(loc === 'appSpecific' ? root : loc, 'downloads');
    },
    settings: {
      concurrentSources: () => settings.get('downloads.concurrentSources'),
      pagesPerChapter: () => settings.get('downloads.pagesPerChapter'),
      saveAsCbz: () => settings.get('downloads.saveAsCbz'),
      writeComicInfo: () => settings.get('downloads.writeComicInfo'),
      keepBookmarked: () => settings.get('downloads.keepBookmarked'),
      wifiOnly: () => settings.get('downloads.wifiOnly'),
    },
    network: net.current,
    descramble: async (uri, t) => {
      const m = rnyomiNative();
      if (!m) return false;
      await m.descrambleImage(uri, uri, t.cols, t.rows, t.order);
      return true;
    },
  });
  net.subscribe(() => downloads.networkChanged());
  // DAT-05 on startup, then resume any queued work.
  void downloads
    .reconcile()
    .catch(() => undefined)
    .then(() => downloads.start());
  const refresher = new LibraryRefresher(
    series,
    () => settings.get('library.refresh.skipCompleted'),
    (summary) => downloads.enqueue(newChaptersToQueue(summary, library, settings.get('downloads.autoDownloadNew'))),
  );
  const tools = new NativePageTools({
    fs,
    cacheDir: pagesCacheDir,
    fetchBytes,
    native: rnyomiNative,
    share: (uri, mime, title) => shareAsync(uri, { ...(mime ? { mimeType: mime } : {}), dialogTitle: title }),
  });
  const reader = {
    tools,
    loader: new ChapterLoader({ sources, images: new PageImagePipeline(sources, fetchBytes, pageFiles), local: downloads, localSource: local }),
    tracker: () =>
      new ProgressTracker({
        library,
        incognito: () => settings.get('reader.incognito'),
        deleteAfterRead: () => settings.get('downloads.deleteAfterRead'),
        onDeleteDownloads: (ids) => void downloads.deleteDownloads(ids, { auto: true }),
        onChapterOpened: (c) =>
          downloads.enqueue(aheadToQueue(library, c, settings.get('downloads.downloadAhead'), (id) => downloadQueue.get(id) !== null)),
      }),
  };
  // DL-02 / LIB-09: hold a user-initiated job (Android 14+) or a foreground service while downloads or a refresh run.
  const texts = (): WorkTexts => ({
    refreshing: (done, total) => i18n.t('work.refreshing', { done, total }),
    downloading: (count) => i18n.t('work.downloading', { count }),
    waiting: (reason) => i18n.t(`queue.waiting.${reason}`),
    pause: i18n.t('work.pause'),
    cancel: i18n.t('work.cancel'),
    stoppedTitle: i18n.t('work.stopped.title'),
    stoppedText: i18n.t('work.stopped.text'),
  });
  const work = new BackgroundWork({
    port: new NativeWorkPort(() => i18n.t('work.channel')),
    downloads,
    queue: downloadQueue,
    refresher,
    texts,
    app: appVisibility,
  });
  const updates = new UpdateService(APP_VERSION, githubLatestRelease(fetch));
  // SET-06: the system package installer on Android; the browser elsewhere.
  const updater = new AppUpdater(Platform.OS === 'android' ? expoApkInstaller : null, (url) => void Linking.openURL(url));
  void updater.cleanup(); // APKs from earlier updates
  keepScheduleInSync(settings, refreshSchedule);
  // TRN: AI page translation (the user's own API key, in the secure store).
  const translation = translationFeature({ settings, secrets, store: new TranslationDbStore(db) });
  const readPageBytes = (img: PageImage, signal?: AbortSignal) => pageImageBytes(img, fs, network, signal);
  const appLock = new AppLock(() => settings.get('app.lock'), () => settings.get('app.lockAfter'));
  return { settings, plugins, sources, library, series, refresher, downloads, downloadQueue, local, reader, work, updates, updater, challenges, appLock, auth: localAuthenticator, translation: { feature: translation, readPageBytes }, device: new ExpoReaderDevice(), logs: logService(), folders: { pick: pickSafFolder, label: (p: string) => (p.startsWith('saf:') ? safLabel(p) : p) } };
}

/**
 * Composition root. Opens the database, runs migrations before any UI reads
 * data (DAT-08) and builds the services.
 */
let booted: Extract<BootResult, { status: 'ready' }> | null = null;

/**
 * Boots once per JS runtime: the UI and the headless background task
 * (`RnyomiWork`, started by the native work service) share the same services.
 */
export function boot(): BootResult {
  if (booted) return booted;
  const r = bootFresh();
  if (r.status === 'ready') booted = r;
  return r;
}

function bootFresh(): BootResult {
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

/** Settings → Logs over the native module (SET-04). */
function logService(): LogService | undefined {
  const m = rnyomiNative();
  return m ? { read: () => m.readLogs(), clear: () => m.clearLogs() } : undefined;
}

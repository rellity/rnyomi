/**
 * Screen-test harness: real LibraryStore on node:sqlite, fake sources (ARC-02),
 * fake plugins and in-memory settings. Lives in app/ because it wires data/.
 */
import { act, render } from '@testing-library/react-native';
import type { ComponentType } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import * as nodeFs from 'node:fs';
import * as nodeOs from 'node:os';
import * as nodePath from 'node:path';

import { DownloadStore } from '../../data/downloads/DownloadStore';
import { NodeFileSystem } from '../../data/files/testing/nodeFileSystem';
import { initDatabase } from '../../data/db/openDatabase';
import { openNodeDriver } from '../../data/db/testing/nodeDriver';
import { LibraryStore } from '../../data/library/LibraryStore';
import { Downloader } from '../../domain/downloads/Downloader';
import type { PageFetcher } from '../../domain/downloads/types';
import { LibraryRefresher } from '../../domain/library/LibraryRefresher';
import { LocalSource } from '../../domain/local/LocalSource';
import { SeriesService } from '../../domain/library/SeriesService';
import type { OrientationSetting, ReaderDevice } from '../../domain/reader/device';
import { ChapterLoader, type PageImage, type PageImageLoader, type PageTools } from '../../domain/reader/pages';
import { ProgressTracker } from '../../domain/reader/ProgressTracker';
import { FakePluginService } from '../../domain/plugins/testing/FakePluginService';
import { InMemorySettings } from '../../domain/settings/testing/InMemorySettings';
import { FakeSource, FakeSourceGateway } from '../../domain/sources/testing/FakeSource';
import { ServicesProvider, type Services } from '../../features/shared/services';
import { initI18n } from '../../i18n';

initI18n('en');

const navListeners = new Map<string, Set<() => void>>();

export const mockNav = {
  navigate: jest.fn(),
  replace: jest.fn(),
  goBack: jest.fn(),
  setOptions: jest.fn(),
  addListener: jest.fn((event: string, cb: () => void) => {
    const set = navListeners.get(event) ?? new Set();
    set.add(cb);
    navListeners.set(event, set);
    return () => set.delete(cb);
  }),
  /** Test helper: fire a navigation event such as 'focus' (coming back to the screen). */
  emit(event: string) {
    for (const cb of [...(navListeners.get(event) ?? [])]) cb();
  },
};

export function makeServices() {
  const db = initDatabase(openNodeDriver());
  const settings = new InMemorySettings();
  const plugins = new FakePluginService();
  const sources = new FakeSourceGateway();
  const library = new LibraryStore(db);
  const series = new SeriesService({ library, sources });
  const refresher = new LibraryRefresher(series, () => settings.get('library.refresh.skipCompleted'));
  const tmp = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'rnyomi-h-'));
  const fs = new NodeFileSystem();
  const downloadQueue = new DownloadStore(db);
  downloadQueue.subscribe(() => library.notifyChanged()); // downloaded flags and counts
  const fetcher: PageFetcher = {
    async fetch() {
      return { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), mime: 'image/png' };
    },
  };
  const downloads = new Downloader({
    repo: downloadQueue,
    library,
    sources,
    fetcher,
    fs,
    root: () => nodePath.join(tmp, 'downloads'),
    sleep: async () => {},
    settings: {
      concurrentSources: () => settings.get('downloads.concurrentSources'),
      pagesPerChapter: () => settings.get('downloads.pagesPerChapter'),
      saveAsCbz: () => settings.get('downloads.saveAsCbz'),
      writeComicInfo: () => settings.get('downloads.writeComicInfo'),
      keepBookmarked: () => settings.get('downloads.keepBookmarked'),
      wifiOnly: () => settings.get('downloads.wifiOnly'),
    },
  });
  const local = new LocalSource(fs, () => [nodePath.join(tmp, 'local')]);
  const images: PageImageLoader & { calls: string[]; animated: Set<string> } = {
    calls: [],
    /** Image URLs to report as animated (RDR-10). */
    animated: new Set(),
    async load(_sourceId, page) {
      images.calls.push(page.imageUrl ?? '');
      return { uri: page.imageUrl ?? '', ...(images.animated.has(page.imageUrl ?? '') ? { animated: true } : {}) };
    },
  };
  const deleted: number[][] = [];
  const tools = new FakePageTools();
  const device = new FakeReaderDevice();
  const reader = {
    tools,
    loader: new ChapterLoader({ sources, images, local: downloads, localSource: local }),
    tracker: () =>
      new ProgressTracker({
        library,
        incognito: () => settings.get('reader.incognito'),
        deleteAfterRead: () => settings.get('downloads.deleteAfterRead'),
        onDeleteDownloads: (ids) => deleted.push(ids),
      }),
  };
  const services: Services = { settings, plugins, sources, library, series, refresher, downloads, downloadQueue, local, reader, device };
  // Fake sources belong to an installed plugin row, so the library does not label them missing.
  db.run(
    `INSERT INTO plugin (id, repoId, name, version, apiVersion, lang, nsfw, sha256, bundlePath, enabled, installedAt, status)
     VALUES ('test.fake', NULL, 'Fake', '1.0.0', '1.0.0', 'en', 0, ?, 'x', 1, 0, 'ok')`,
    ['0'.repeat(64)],
  );
  const addSource = (id: string, over: ConstructorParameters<typeof FakeSource>[0] = { id }) => {
    db.run('INSERT OR IGNORE INTO source (id, pluginId, name, lang, supportsLatest) VALUES (?, ?, ?, ?, 1)', [id, 'test.fake', over.name ?? id, over.lang ?? 'en']);
    return sources.add(new FakeSource({ ...over, id }));
  };
  return { db, services, settings, plugins, sources, library, series, refresher, addSource, images, deleted, downloads, downloadQueue, local, tmp, tools, device };
}

/** PageTools stand-in: per-URI analyses and slices; records shares. */
export class FakePageTools implements PageTools {
  analyses = new Map<string, Awaited<ReturnType<PageTools['analyze']>>>();
  sliceMap = new Map<string, { uri: string; width: number; height: number }[]>();
  shared: { uri: string; name: string }[] = [];
  analyzed: string[] = [];
  async analyze(img: PageImage) {
    this.analyzed.push(img.uri);
    return this.analyses.get(img.uri) ?? null;
  }
  async slices(img: PageImage) {
    return this.sliceMap.get(img.uri) ?? null;
  }
  async share(img: PageImage, name: string) {
    this.shared.push({ uri: img.uri, name });
    return true;
  }
}

/** ReaderDevice stand-in: press volume keys and inspect locks. */
export class FakeReaderDevice implements ReaderDevice {
  private onKey: ((k: 'up' | 'down') => void) | null = null;
  locks: OrientationSetting[] = [];
  unlocked = 0;
  secure: boolean[] = [];
  barsHidden: boolean[] = [];
  get capturing() {
    return this.onKey !== null;
  }
  captureVolumeKeys(onKey: (k: 'up' | 'down') => void) {
    this.onKey = onKey;
    return () => {
      if (this.onKey === onKey) this.onKey = null;
    };
  }
  async lockOrientation(o: OrientationSetting) {
    this.locks.push(o);
    return () => void this.unlocked++;
  }
  setSecure(on: boolean) {
    this.secure.push(on);
  }
  setSystemBarsHidden(hidden: boolean) {
    this.barsHidden.push(hidden);
  }
  press(k: 'up' | 'down') {
    this.onKey?.(k);
  }
}

/** Taps a ZoomableView (gesture tap) at screen coordinates. */
export async function tapAt(testID: string, x: number, y: number) {
  await act(async () => {
    fireGestureHandler(getByGestureTestId(`${testID}-tap`), [{ x, y, absoluteX: x, absoluteY: y }]);
  });
}

export type Harness = ReturnType<typeof makeServices>;

/** Renders a stack screen with mocked navigation props. */
export async function renderScreen<P extends object>(
  h: Harness,
  Screen: ComponentType<P>,
  name: string,
  params: Record<string, unknown> | undefined,
) {
  const props = { route: { key: name, name, params }, navigation: mockNav } as unknown as P;
  return render(
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 300, height: 600 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <ServicesProvider services={h.services}>
          <Screen {...props} />
        </ServicesProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>,
  );
}

/** Lets pending promises (fake source calls) settle. */
export const flush = () => new Promise((r) => setTimeout(r, 0));

/** Presses a header button the screen registered through navigation.setOptions. */
export function pressHeader(testID: string): void {
  const calls = mockNav.setOptions.mock.calls as [{ headerRight?: () => unknown }][];
  for (let i = calls.length - 1; i >= 0; i--) {
    const el = calls[i]![0].headerRight?.();
    const hit = findByTestId(el, testID);
    if (hit) {
      hit.props.onPress();
      return;
    }
  }
  throw new Error(`no header button ${testID}`);
}

type El = { props?: { testID?: string; onPress?: () => void; children?: unknown } } | null | undefined;
function findByTestId(el: unknown, id: string): { props: { onPress: () => void } } | null {
  const e = el as El;
  if (!e || typeof e !== 'object') return null;
  if (e.props?.testID === id) return e as { props: { onPress: () => void } };
  const kids = e.props?.children;
  for (const k of Array.isArray(kids) ? kids : [kids]) {
    const hit = findByTestId(k, id);
    if (hit) return hit;
  }
  return null;
}

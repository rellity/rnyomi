/**
 * Screen-test harness: real LibraryStore on node:sqlite, fake sources (ARC-02),
 * fake plugins and in-memory settings. Lives in app/ because it wires data/.
 */
import { render } from '@testing-library/react-native';
import type { ComponentType } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { initDatabase } from '../../data/db/openDatabase';
import { openNodeDriver } from '../../data/db/testing/nodeDriver';
import { LibraryStore } from '../../data/library/LibraryStore';
import { LibraryRefresher } from '../../domain/library/LibraryRefresher';
import { SeriesService } from '../../domain/library/SeriesService';
import { ChapterLoader, type PageImageLoader } from '../../domain/reader/pages';
import { ProgressTracker } from '../../domain/reader/ProgressTracker';
import { FakePluginService } from '../../domain/plugins/testing/FakePluginService';
import { InMemorySettings } from '../../domain/settings/testing/InMemorySettings';
import { FakeSource, FakeSourceGateway } from '../../domain/sources/testing/FakeSource';
import { ServicesProvider, type Services } from '../../features/shared/services';
import { initI18n } from '../../i18n';

initI18n('en');

export const mockNav = {
  navigate: jest.fn(),
  replace: jest.fn(),
  goBack: jest.fn(),
  setOptions: jest.fn(),
};

export function makeServices() {
  const db = initDatabase(openNodeDriver());
  const settings = new InMemorySettings();
  const plugins = new FakePluginService();
  const sources = new FakeSourceGateway();
  const library = new LibraryStore(db);
  const series = new SeriesService({ library, sources });
  const refresher = new LibraryRefresher(series, () => settings.get('library.refresh.skipCompleted'));
  const images: PageImageLoader & { calls: string[] } = {
    calls: [],
    async load(_sourceId, page) {
      images.calls.push(page.imageUrl ?? '');
      return { uri: page.imageUrl ?? '' };
    },
  };
  const deleted: number[][] = [];
  const reader = {
    loader: new ChapterLoader({ sources, images }),
    tracker: () =>
      new ProgressTracker({
        library,
        incognito: () => settings.get('reader.incognito'),
        deleteAfterRead: () => settings.get('downloads.deleteAfterRead'),
        onDeleteDownloads: (ids) => deleted.push(ids),
      }),
  };
  const services: Services = { settings, plugins, sources, library, series, refresher, reader };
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
  return { db, services, settings, plugins, sources, library, series, refresher, addSource, images, deleted };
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
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 300, height: 600 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <ServicesProvider services={h.services}>
        <Screen {...props} />
      </ServicesProvider>
    </SafeAreaProvider>,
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

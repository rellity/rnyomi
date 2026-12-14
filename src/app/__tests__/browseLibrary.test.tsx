import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { SourceError } from '../../domain/sources/errors';
import { orderForGlobalSearch, runGlobalSearch } from '../../domain/sources/globalSearch';
import { SourcesTab } from '../../features/browse/components/SourcesTab';
import { GlobalSearchScreen } from '../../features/browse/screens/GlobalSearchScreen';
import { OpenLinkScreen } from '../../features/browse/screens/OpenLinkScreen';
import { LibraryScreen } from '../../features/library/screens/LibraryScreen';
import { ServicesProvider } from '../../features/shared/services';
import en from '../../i18n/en.json';
import { flush, makeServices, mockNav, pressHeader, renderScreen } from '../testing/harness';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNav,
}));

beforeEach(() => jest.clearAllMocks());

describe('@req BRW-01 Sources tab through the gateway', () => {
  it('lists available sources only, grouped, pinned first', async () => {
    const h = makeServices();
    h.addSource('a', { id: 'a', name: 'Alpha' });
    h.sources.add(h.sources.get('a') as never, {});
    h.addSource('b', { id: 'b', name: 'Bravo' });
    h.sources.setPinned('b', true);
    const off = h.addSource('c', { id: 'c', name: 'Charlie' });
    h.sources.add(off, { available: false });
    await render(
      <ServicesProvider services={h.services}>
        <SourcesTab onGoToPlugins={jest.fn()} />
      </ServicesProvider>,
    );
    expect(screen.getByText(en['sources.pinned'])).toBeTruthy();
    expect(screen.getAllByText('Bravo')).toHaveLength(2); // pinned + language group
    expect(screen.getByText('Alpha')).toBeTruthy();
    expect(screen.queryByText('Charlie')).toBeNull();
    await fireEvent.press(screen.getByTestId('source-a'));
    expect(mockNav.navigate).toHaveBeenCalledWith('Catalogue', { sourceId: 'a' });
  });
});

describe('global search', () => {
  it('@req BRW-06 a new query cancels the previous run and discards its results', async () => {
    const h = makeServices();
    const a = h.addSource('a', { id: 'a', name: 'Alpha' });
    a.series = [{ ref: { url: '/1', title: 'Old match' } }, { ref: { url: '/2', title: 'New match' } }];
    let open!: () => void;
    a.gate = new Promise((r) => (open = r));
    const updates: string[] = [];
    const first = new AbortController();
    const run1 = runGlobalSearch(h.sources, h.sources.list(), 'old', first.signal, (_, s) => updates.push(`1:${s.status}`));
    first.abort();
    a.gate = null;
    open();
    await run1;
    expect(updates).not.toContain('1:done');
    const second = new AbortController();
    let items: unknown[] = [];
    await runGlobalSearch(h.sources, h.sources.list(), 'new', second.signal, (_, s) => s.status === 'done' && (items = s.items));
    expect(items).toEqual([{ url: '/2', title: 'New match' }]);
  });

  it('runs pinned sources first and at most 5 at a time', async () => {
    const h = makeServices();
    for (let i = 0; i < 8; i++) h.addSource(`s${i}`, { id: `s${i}`, name: `S${i}` });
    h.sources.setPinned('s7', true);
    expect(orderForGlobalSearch(h.sources.list())[0]!.id).toBe('s7');
    let active = 0;
    let peak = 0;
    for (const e of h.sources.list()) {
      const src = h.sources.get(e.id) as unknown as { search: (...a: unknown[]) => Promise<unknown> };
      src.search = async () => {
        peak = Math.max(peak, ++active);
        await flush();
        active--;
        return { items: [], hasNextPage: false };
      };
    }
    await runGlobalSearch(h.sources, h.sources.list(), 'q', new AbortController().signal, () => undefined);
    expect(peak).toBe(5);
  });

  it('@req BRW-07 results in the library are badged; per-source errors show the code', async () => {
    const h = makeServices();
    const a = h.addSource('a', { id: 'a', name: 'Alpha' });
    const b = h.addSource('b', { id: 'b', name: 'Bravo' });
    a.series = [{ ref: { url: '/1', title: 'Match one' } }, { ref: { url: '/2', title: 'Match two' } }];
    b.failNext.search = new SourceError('TIMEOUT');
    h.library.setInLibrary([h.series.open('a', { url: '/2', title: 'Match two' })], true);
    await renderScreen(h, GlobalSearchScreen, 'GlobalSearch', { query: 'match' });
    await act(async () => {
      await flush();
      await flush();
    });
    expect(screen.getByLabelText('Match two, In library')).toBeTruthy();
    expect(screen.getByLabelText('Match one')).toBeTruthy();
    expect(screen.getByText('Failed: TIMEOUT')).toBeTruthy();
  });
});

describe('@req ARC-06 open a shared link', () => {
  it('opens the matching series; unknown links show the message', async () => {
    const h = makeServices();
    const a = h.addSource('a', { id: 'a', name: 'Alpha' });
    a.series = [{ ref: { url: '/series/x', title: 'X' } }];
    await renderScreen(h, OpenLinkScreen, 'OpenLink', { url: 'https://fake.test/series/x' });
    await act(flush);
    const id = h.library.findSeries('a', '/series/x')!.id;
    expect(mockNav.replace).toHaveBeenCalledWith('SeriesDetails', { mangaId: id });

    await renderScreen(h, OpenLinkScreen, 'OpenLink', { url: 'https://nowhere.test/a' });
    await act(flush);
    expect(screen.getByText(en['openLink.notFound'])).toBeTruthy();
  });
});

describe('library screen', () => {
  function seed() {
    const h = makeServices();
    h.addSource('a', { id: 'a', name: 'Alpha' });
    const mk = (title: string, genres: string[] = []) => {
      const id = h.series.open('a', { url: `/${title}`, title });
      h.library.applyDetails(id, { genres });
      h.library.syncChapters(id, [{ url: '/1', name: 'Chapter 1' }, { url: '/2', name: 'Chapter 2' }]);
      h.library.setInLibrary([id], true);
      return id;
    };
    return { h, ids: [mk('Narutó', ['Action']), mk('Bleach', ['Action Comedy']), mk('Mushi')] };
  }

  it('@req ARC-05 empty states: empty library and filters hiding everything', async () => {
    const h = makeServices();
    await renderScreen(h, LibraryScreen, 'Library', undefined);
    expect(screen.getByText(en['library.empty.title'])).toBeTruthy();
    const s = seed();
    s.h.settings.set('library.filter', { downloaded: 'include', unread: 'ignore', started: 'ignore', bookmarked: 'ignore', completed: 'ignore' });
    await renderScreen(s.h, LibraryScreen, 'Library', undefined);
    expect(screen.getByText(en['library.filtered'])).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText(en['library.clearFilters']));
    });
    expect(screen.getByText('Mushi')).toBeTruthy();
  });

  it('@req LIB-04 search ignores diacritics; genre: is exact', async () => {
    jest.useFakeTimers();
    const { h } = seed();
    await renderScreen(h, LibraryScreen, 'Library', { search: 'genre:action' });
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(screen.getByText('Narutó')).toBeTruthy();
    expect(screen.queryByText('Bleach')).toBeNull();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('library-search'), 'naruto');
      jest.advanceTimersByTime(200);
    });
    expect(screen.getByText('Narutó')).toBeTruthy();
    expect(screen.queryByText('Mushi')).toBeNull();
    jest.useRealTimers();
  });

  it('@req LIB-07 unread badge is live', async () => {
    const { h, ids } = seed();
    await renderScreen(h, LibraryScreen, 'Library', undefined);
    expect(screen.getByLabelText('Mushi, 2')).toBeTruthy();
    await act(async () => h.library.setRead([h.library.getChapters(ids[2]!)[0]!.id], true));
    expect(screen.getByLabelText('Mushi, 1')).toBeTruthy();
  });

  it('@req LIB-10 refresh summary and LIB-06 bulk selection', async () => {
    const { h, ids } = seed();
    const a = h.sources.get('a') as unknown as { series: unknown[] };
    a.series = [{ ref: { url: '/Mushi', title: 'Mushi' }, chapters: [{ url: '/3', name: 'Chapter 3' }, { url: '/2', name: 'Chapter 2' }, { url: '/1', name: 'Chapter 1' }] }];
    await renderScreen(h, LibraryScreen, 'Library', undefined);
    await act(async () => {
      pressHeader('lib-refresh');
      await flush();
      await flush();
    });
    expect(screen.getByText(/1 new chapter in 1 series\. 2 failed\./)).toBeTruthy();

    await act(async () => {
      fireEvent(screen.getByTestId(`lib-item-${ids[0]}`), 'longPress');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId(`lib-item-${ids[1]}`));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('lib-sel-read'));
    });
    expect(h.library.getChapters(ids[0]!).every((c) => c.read)).toBe(true);
    expect(h.library.getChapters(ids[1]!).every((c) => c.read)).toBe(true);
    expect(h.library.getChapters(ids[2]!).some((c) => !c.read)).toBe(true);
  });
});

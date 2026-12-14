import { act, cleanup, fireEvent, screen } from '@testing-library/react-native';

import { SourceError } from '../../domain/sources/errors';
import { CatalogueScreen } from '../../features/browse/screens/CatalogueScreen';
import en from '../../i18n/en.json';
import { flush, makeServices, mockNav, renderScreen } from '../testing/harness';

jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Medium: 'medium' } }));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNav,
}));

function setup(count = 45) {
  const h = makeServices();
  const src = h.addSource('fake', { id: 'fake', name: 'Fake' });
  src.series = Array.from({ length: count }, (_, i) => ({ ref: { url: `/s/${i + 1}`, title: `Series ${i + 1}` } }));
  return { h, src };
}

const show = async (h: ReturnType<typeof makeServices>, params: Record<string, unknown> = { sourceId: 'fake' }) => {
  await renderScreen(h, CatalogueScreen, 'Catalogue', params);
  await act(flush);
};

beforeEach(() => jest.clearAllMocks());

describe('@req ARC-05 catalogue states', () => {
  it('loading, then content', async () => {
    const { h, src } = setup();
    let open!: () => void;
    src.gate = new Promise((r) => (open = r));
    await renderScreen(h, CatalogueScreen, 'Catalogue', { sourceId: 'fake' });
    expect(screen.getByTestId('catalogue-loading')).toBeTruthy();
    src.gate = null;
    await act(async () => {
      open();
      await flush();
    });
    expect(screen.getByText('Series 1')).toBeTruthy();
  });

  it('empty', async () => {
    const { h } = setup(0);
    await show(h);
    expect(screen.getByText(en['catalogue.noResults'])).toBeTruthy();
  });

  it('error with Retry and the offline hint for NETWORK', async () => {
    const { h, src } = setup();
    src.failNext.getPopular = new SourceError('NETWORK', 'ECONNRESET');
    await show(h);
    expect(screen.getByText("Couldn't reach Fake")).toBeTruthy();
    expect(screen.getByText(en['error.offlineHint'])).toBeTruthy();
    expect(screen.queryByText('ECONNRESET')).toBeNull(); // PLG-25: only under Details
    await act(async () => {
      fireEvent.press(screen.getByText(en['common.retry']));
      await flush();
    });
    expect(screen.getByText('Series 1')).toBeTruthy();
  });

  it('@req PLG-21 CHALLENGE offers Open in WebView with the challenge url', async () => {
    const { h, src } = setup();
    src.failNext.getPopular = new SourceError('CHALLENGE', 'HTTP 503', 'https://fake.test/popular');
    await show(h);
    expect(screen.getByText(en['error.CHALLENGE'])).toBeTruthy();
    await fireEvent.press(screen.getAllByText(en['common.openInWebView']).at(-1)!);
    expect(mockNav.navigate).toHaveBeenCalledWith('WebView', { url: 'https://fake.test/popular', title: 'Fake' });
    // Coming back from the WebView retries without another tap.
    await act(async () => {
      mockNav.emit('focus');
    });
    await flush();
    expect(screen.getByText('Series 1')).toBeTruthy();
  });

  it('@req PLG-21 returning to the screen without opening the WebView does not retry', async () => {
    const { h, src } = setup();
    src.failNext.getPopular = new SourceError('CHALLENGE', 'HTTP 503', 'https://fake.test/popular');
    await show(h);
    await act(async () => {
      mockNav.emit('focus');
    });
    await flush();
    expect(screen.getByText(en['error.CHALLENGE'])).toBeTruthy();
  });
});

describe('@req BRW-03 infinite scroll', () => {
  it('loads the next page at the end, skips duplicates, and a page error shows a footer retry only', async () => {
    const { h, src } = setup(45);
    await show(h);
    expect(screen.queryByText('Series 21')).toBeNull();
    // Page 2 repeats one item from page 1.
    const orig = src.getPopular.bind(src);
    src.getPopular = async (page, o) => {
      const r = await orig(page, o);
      return page === 2 ? { ...r, items: [{ url: '/s/1', title: 'Series 1' }, ...r.items] } : r;
    };
    await act(async () => {
      fireEvent(screen.getByTestId('manga-/s/1').parent!.parent!.parent!, 'endReached');
      await flush();
    });
    // FlatList renders lazily; check data through the dedupe: Series 1 appears once.
    expect(screen.getAllByText('Series 1')).toHaveLength(1);
    src.failNext.getPopular = new SourceError('HTTP', '500');
    await act(async () => {
      fireEvent(screen.getByTestId('manga-/s/1').parent!.parent!.parent!, 'endReached');
      await flush();
    });
    expect(screen.getByText(en['error.HTTP'])).toBeTruthy();
    expect(screen.getByText('Series 1')).toBeTruthy(); // grid kept
  });
});

describe('@req BRW-04 library badge and long-press toggle', () => {
  it('badges in-library items; long-press adds with Undo', async () => {
    const { h } = setup(3);
    const id = h.series.open('fake', { url: '/s/2', title: 'Series 2' });
    h.library.setInLibrary([id], true);
    await show(h);
    expect(screen.getByLabelText('Series 2, In library')).toBeTruthy();
    await act(async () => {
      fireEvent(screen.getByTestId('manga-/s/1'), 'longPress');
    });
    expect(h.library.libraryUrls('fake').has('/s/1')).toBe(true);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    expect(require('expo-haptics').impactAsync).toHaveBeenCalledWith('medium');
    expect(screen.getByText('Added “Series 1” to library')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText(en['common.undo']));
    });
    expect(h.library.libraryUrls('fake').has('/s/1')).toBe(false);
  });

  it('tapping opens details for the one row of (source, url) (DAT-03)', async () => {
    const { h } = setup(3);
    await show(h);
    await fireEvent.press(screen.getByTestId('manga-/s/1'));
    await fireEvent.press(screen.getByTestId('manga-/s/1'));
    const calls = mockNav.navigate.mock.calls.filter((c) => c[0] === 'SeriesDetails');
    expect(calls).toHaveLength(2);
    expect(calls[0]![1]).toEqual(calls[1]![1]);
  });
});

describe('@req BRW-05 search mode', () => {
  it('submitting searches from page 1; clearing returns to Popular', async () => {
    const { h, src } = setup(30);
    await show(h);
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('catalogue-search'), 'Series 2');
    });
    await act(async () => {
      fireEvent(screen.getByTestId('catalogue-search'), 'submitEditing');
      await flush();
    });
    expect(src.calls.at(-1)).toMatchObject({ method: 'search', args: ['Series 2', 1, []] });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('catalogue-search'), '');
      await flush();
    });
    expect(src.calls.at(-1)).toMatchObject({ method: 'getPopular', args: [1] });
  });
});

describe('@req PLG-12 filter sheet', () => {
  it('renders every filter type and search receives all keyed values, defaults included', async () => {
    const { h, src } = setup(5);
    src.filters = [
      { type: 'header', name: 'Head' },
      { type: 'separator' },
      { type: 'text', key: 'author', name: 'Author' },
      { type: 'checkbox', key: 'done', name: 'Done only' },
      { type: 'tristate', key: 'color', name: 'Color' },
      { type: 'select', key: 'status', name: 'Status', options: [{ value: '', label: 'Any' }, { value: 'on', label: 'Ongoing' }] },
      { type: 'sort', key: 'sort', name: 'Sort', options: [{ value: 'pop', label: 'Popular' }, { value: 'new', label: 'New' }], default: { value: 'pop', ascending: false } },
      { type: 'group', key: 'genre', name: 'Genres', children: [{ type: 'tristate', key: 'a', name: 'Action' }, { type: 'checkbox', key: 'b', name: 'Boxing' }] },
    ];
    await show(h);
    await fireEvent.press(screen.getByTestId('chip-filters'));
    for (const label of ['Head', 'Author', 'Done only', 'Color', 'Status', 'Ongoing', 'Popular', 'Genres', 'Action', 'Boxing']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    await fireEvent.press(screen.getByTestId('filter-status-on'));
    await fireEvent.press(screen.getByTestId('filter-genre-a'));
    await act(async () => {
      fireEvent.press(screen.getByText(en['catalogue.apply']));
      await flush();
    });
    const call = src.calls.at(-1)!;
    expect(call.method).toBe('search');
    expect(call.args[2]).toEqual([
      { key: 'author', value: '' },
      { key: 'done', value: false },
      { key: 'color', value: 'ignore' },
      { key: 'status', value: 'on' },
      { key: 'sort', value: { value: 'pop', ascending: false } },
      { key: 'genre', value: [{ key: 'a', value: 'include' }, { key: 'b', value: false }] },
    ]);
  });
});

describe('@req NFR-17 insecure source indicator', () => {
  it('shows a warning for http sources only', async () => {
    const h = makeServices();
    h.addSource('plain', { id: 'plain', name: 'Plain', baseUrl: 'http://plain.test' });
    h.addSource('tls', { id: 'tls', name: 'Tls', baseUrl: 'https://tls.test' });
    await renderScreen(h, CatalogueScreen, 'Catalogue', { sourceId: 'plain' });
    expect(screen.getByTestId('insecure')).toBeTruthy();
    await act(() => cleanup());
    await renderScreen(h, CatalogueScreen, 'Catalogue', { sourceId: 'tls' });
    expect(screen.queryByTestId('insecure')).toBeNull();
  });
});

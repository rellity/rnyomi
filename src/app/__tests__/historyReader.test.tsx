import { act, cleanup, fireEvent, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { SeriesDetailsScreen } from '../../features/details/screens/SeriesDetailsScreen';
import { HistoryScreen } from '../../features/history/screens/HistoryScreen';
import { LibraryScreen } from '../../features/library/screens/LibraryScreen';
import { ReaderScreen } from '../../features/reader/screens/ReaderScreen';
import en from '../../i18n/en.json';
import { flush, makeServices, mockNav, pressHeader, renderScreen, tapAt } from '../testing/harness';

// The real FlashList, recording its latest props (its items aren't reachable from the rendered views).
jest.mock('@shopify/flash-list', () => {
  const actual = jest.requireActual('@shopify/flash-list');
  const React = jest.requireActual('react');
  const mod = { ...actual, lastProps: null as unknown };
  mod.FlashList = React.forwardRef(function RecordedFlashList(props: Record<string, unknown>, ref: unknown) {
    mod.lastProps = props;
    return React.createElement(actual.FlashList, { ...props, ref });
  });
  return mod;
});

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNav,
}));

async function setup() {
  const h = makeServices();
  const src = h.addSource('fake', { id: 'fake', name: 'Fake' });
  src.series = ['Alpha', 'Beta'].map((title) => ({
    ref: { url: `/${title}`, title },
    chapters: [3, 2, 1].map((n) => ({ url: `/${title}/c${n}`, name: `${title} ${n}`, number: n })),
  }));
  const ids: number[] = [];
  for (const s of src.series) {
    const id = h.series.open('fake', s.ref);
    await h.series.refresh(id);
    ids.push(id);
  }
  const ch = (id: number) => h.library.getChapters(id).sort((a, b) => a.number - b.number);
  return { h, src, ids, ch };
}

beforeEach(() => jest.clearAllMocks());

describe('@req HIS-01 history list', () => {
  it('one row per series newest first, with day headers and search', async () => {
    const { h, ids, ch } = await setup();
    const now = Date.now();
    h.library.touchHistory(ch(ids[0]!)[0]!.id, now - 2 * 86_400_000);
    h.library.touchHistory(ch(ids[1]!)[1]!.id, now);
    await renderScreen(h, HistoryScreen, 'History', undefined);
    expect(screen.getByText(en['history.today'])).toBeTruthy();
    const rows = screen.getAllByTestId(/^his-row-/).map((r) => r.props.testID);
    expect(rows).toEqual([`his-row-${ids[1]}`, `his-row-${ids[0]}`]);
    await act(() => pressHeader('his-search'));
    await act(() => fireEvent.changeText(screen.getByTestId('history-search'), 'alp'));
    await act(() => new Promise((r) => setTimeout(r, 200)));
    expect(screen.getAllByTestId(/^his-row-/)).toHaveLength(1);
  });

  it('empty state mentions incognito', async () => {
    const { h } = await setup();
    h.settings.set('reader.incognito', true);
    await renderScreen(h, HistoryScreen, 'History', undefined);
    expect(screen.getByText(en['history.empty.incognito'])).toBeTruthy();
  });
});

describe('@req HIS-02 resume', () => {
  it('unread → that chapter; read → next; none → details', async () => {
    const { h, ids, ch } = await setup();
    const [c1, c2, c3] = ch(ids[0]!);
    h.library.touchHistory(c1!.id, Date.now());
    await renderScreen(h, HistoryScreen, 'History', undefined);
    await fireEvent.press(screen.getByTestId(`his-resume-${ids[0]}`));
    expect(mockNav.navigate).toHaveBeenLastCalledWith('Reader', { mangaId: ids[0], chapterId: c1!.id });
    await act(() => h.library.saveProgress(c1!.id, { read: true }));
    await fireEvent.press(screen.getByTestId(`his-resume-${ids[0]}`));
    expect(mockNav.navigate).toHaveBeenLastCalledWith('Reader', { mangaId: ids[0], chapterId: c2!.id });
    await act(() => {
      h.library.saveProgress(c3!.id, { read: true });
      h.library.touchHistory(c3!.id, Date.now() + 1);
    });
    await fireEvent.press(screen.getByTestId(`his-resume-${ids[0]}`));
    expect(mockNav.navigate).toHaveBeenLastCalledWith('SeriesDetails', { mangaId: ids[0] });
    expect(screen.getByText(en['history.noNext'])).toBeTruthy();
  });
});

describe('@req HIS-03 remove and clear', () => {
  it('removes one entry or the series, and clear-all keeps read state', async () => {
    const { h, ids, ch } = await setup();
    const [c1, c2] = ch(ids[0]!);
    h.library.saveProgress(c1!.id, { read: true });
    h.library.touchHistory(c1!.id, 1);
    h.library.touchHistory(c2!.id, 2);
    h.library.touchHistory(ch(ids[1]!)[0]!.id, 3);
    await renderScreen(h, HistoryScreen, 'History', undefined);
    await fireEvent.press(screen.getByTestId(`his-remove-${ids[0]}`));
    await fireEvent.press(screen.getByTestId('his-remove-confirm'));
    expect(h.library.history({ search: '', limit: 50, offset: 0 }).find((r) => r.mangaId === ids[0])!.chapterId).toBe(c1!.id);
    await fireEvent.press(screen.getByTestId(`his-remove-${ids[0]}`));
    await fireEvent(screen.getByTestId('his-remove-all'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('his-remove-confirm'));
    expect(screen.queryByTestId(`his-row-${ids[0]}`)).toBeNull();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.[1]?.onPress?.());
    await act(() => pressHeader('his-clear'));
    expect(alert).toHaveBeenCalled();
    expect(screen.getByText(en['history.empty.title'])).toBeTruthy();
    expect(h.library.getChapter(c1!.id)!.read).toBe(true);
  });
});

describe('@req HIS-05 reading time', () => {
  it('shows time per series in history, the overall total, and per chapter and series on details; clearing history keeps totals', async () => {
    const { h, ids, ch } = await setup();
    const [a1, a2] = ch(ids[0]!);
    const b1 = ch(ids[1]!)[0]!;
    h.library.touchHistory(a1!.id, 1);
    h.library.touchHistory(a2!.id, 2);
    h.library.touchHistory(b1.id, 3);
    h.library.addReadDuration(a1!.id, 50 * 60_000);
    h.library.addReadDuration(a2!.id, 25 * 60_000);
    h.library.addReadDuration(b1.id, 20_000);
    await renderScreen(h, HistoryScreen, 'History', undefined);
    expect(screen.getByTestId('history-total')).toHaveTextContent('Total reading time: 1 h 15 min');
    expect(screen.getByTestId(`his-time-${ids[0]}`)).toHaveTextContent('Read for 1 h 15 min');
    expect(screen.getByTestId(`his-time-${ids[1]}`)).toHaveTextContent('Read for < 1 min');

    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.[1]?.onPress?.());
    await act(() => pressHeader('his-clear'));
    expect(alert).toHaveBeenCalled();
    expect(screen.getByTestId('history-total')).toHaveTextContent(/1 h 15 min/);

    await act(() => cleanup());
    await renderScreen(h, SeriesDetailsScreen, 'SeriesDetails', { mangaId: ids[0]! });
    await act(flush);
    expect(screen.getByTestId('details-read-time')).toHaveTextContent('Read for 1 h 15 min');
  });

  it('per-chapter time shows on the chapter row while its history entry exists', async () => {
    const { h, ids, ch } = await setup();
    const c = ch(ids[0]!)[0]!;
    h.library.touchHistory(c.id, 1);
    h.library.addReadDuration(c.id, 12 * 60_000);
    await renderScreen(h, SeriesDetailsScreen, 'SeriesDetails', { mangaId: ids[0]! });
    await act(flush);
    expect(screen.getByTestId('details-read-time')).toHaveTextContent('Read for 12 min');
    expect(screen.getAllByText(/12 min/)).toHaveLength(2); // series total and the chapter row
  });
});

describe('@req RDR-20 continue reading from the library', () => {
  it('opens the DET-05 chapter', async () => {
    const { h, ids, ch } = await setup();
    h.library.setInLibrary([ids[0]!], true);
    h.library.saveProgress(ch(ids[0]!)[0]!.id, { read: true });
    await renderScreen(h, LibraryScreen, 'Library', undefined);
    await fireEvent.press(screen.getByTestId(`lib-continue-${ids[0]}`));
    expect(mockNav.navigate).toHaveBeenCalledWith('Reader', { mangaId: ids[0], chapterId: ch(ids[0]!)[1]!.id });
  });
});

async function openReader(h: Awaited<ReturnType<typeof setup>>['h'], mangaId: number, chapterId: number) {
  await renderScreen(h, ReaderScreen, 'Reader', { mangaId, chapterId });
  await act(() => fireEvent(screen.getByTestId('reader'), 'layout', { nativeEvent: { layout: { width: 300, height: 600 } } }));
  await act(flush);
  await act(flush);
}

describe('@req RDR-07 reader renders pages from the source', () => {
  it('shows images, the page number and the overlay on a centre tap', async () => {
    const { h, ids, ch } = await setup();
    const c = ch(ids[0]!)[0]!;
    h.settings.set('reader.showTapZonesOnOpen', false);
    await openReader(h, ids[0]!, c.id);
    expect(screen.getByTestId('page-image-1').props.source).toMatchObject({ uri: `https://fake.test${c.url}/0.png` });
    expect(screen.getByTestId('page-number').props.children).toBe('1 / 5');
    expect(h.library.history({ search: '', limit: 5, offset: 0 })[0]!.chapterId).toBe(c.id); // RDR-13
    await tapAt('page-zoom-1', 150, 300);
    expect(screen.getByTestId('reader-overlay')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('reader-bookmark'));
    expect(h.library.getChapter(c.id)!.bookmark).toBe(true);
  });

  it('error state with retry', async () => {
    const { h, src, ids, ch } = await setup();
    const { SourceError } = await import('../../domain/sources/errors');
    src.failNext.getPages = new SourceError('NETWORK');
    await openReader(h, ids[0]!, ch(ids[0]!)[0]!.id);
    await fireEvent.press(screen.getByTestId('reader-retry'));
    await act(flush);
    await act(flush);
    expect(screen.getByTestId('page-image-1')).toBeTruthy();
  });
});

describe('@req RDR-01 mode from the reader sheet', () => {
  it('saves per series and resets', async () => {
    const { h, ids, ch } = await setup();
    h.settings.set('reader.showTapZonesOnOpen', false);
    await openReader(h, ids[0]!, ch(ids[0]!)[0]!.id);
    await tapAt('page-zoom-1', 150, 300);
    await fireEvent.press(screen.getByTestId('reader-settings'));
    await fireEvent.press(screen.getByTestId('mode-webtoon'));
    expect(h.library.getSeries(ids[0]!)!.readerMode).toBe('webtoon');
    await fireEvent.press(screen.getByTestId('mode-reset'));
    expect(h.library.getSeries(ids[0]!)!.readerMode).toBeNull();
  });
});

describe('@req RDR-14 transition page', () => {
  const swipeTo = async (index: number) => {
    await act(async () => {
      fireEvent(screen.getByTestId('reader-pager'), 'scrollBeginDrag', { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
      fireEvent(screen.getByTestId('reader-pager'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: index * 300, y: 0 } } });
    });
    await act(flush);
    await act(flush);
  };

  it('@req RDR-15 swiping past the transition opens the next chapter, with no button', async () => {
    const { h, ids, ch } = await setup();
    const [c1, c2] = ch(ids[0]!);
    h.settings.set('reader.showTapZonesOnOpen', false);
    h.library.saveProgress(c1!.id, { lastPageRead: 4 });
    await openReader(h, ids[0]!, c1!.id);
    expect(screen.getByText('Next: Alpha 2')).toBeTruthy();
    // Just the chapters: no download state, no hint, no button.
    expect(screen.queryByText(en['reader.notDownloaded'])).toBeNull();
    expect(screen.queryByText(en['reader.swipeNext'])).toBeNull();
    expect(screen.queryByTestId('transition-go-next')).toBeNull();
    // Past the card waits the next chapter's first page (preloaded near the end).
    expect(screen.getByTestId('edge1-image-1').props.source.uri).toBe(`https://fake.test${c2!.url}/0.png`);
    // Items: transition, 5 pages, transition, next chapter's start.
    await swipeTo(6);
    expect(h.library.getChapter(c1!.id)!.read).toBe(true); // reaching the transition finishes the chapter (RDR-12)
    await swipeTo(7);
    expect(screen.getByTestId('page-image-1').props.source.uri).toBe(`https://fake.test${c2!.url}/0.png`);
    expect(screen.getByTestId('page-number').props.children).toBe('1 / 5');
  });

  it('@req RDR-15 swiping back past the first transition opens the previous chapter at its last page', async () => {
    const { h, ids, ch } = await setup();
    const [c1, c2] = ch(ids[0]!);
    h.settings.set('reader.showTapZonesOnOpen', false);
    await openReader(h, ids[0]!, c2!.id);
    // Items: previous chapter's end, transition, 5 pages, transition, next chapter's start.
    await swipeTo(0);
    expect(screen.getByTestId('page-number').props.children).toBe('5 / 5');
    expect(screen.getByTestId('page-image-5').props.source.uri).toBe(`https://fake.test${c1!.url}/4.png`);
  });

  it('the last chapter ends at its transition; nothing lies past it', async () => {
    const { h, ids, ch } = await setup();
    const c3 = ch(ids[0]!)[2]!;
    h.settings.set('reader.showTapZonesOnOpen', false);
    h.library.saveProgress(c3.id, { lastPageRead: 4 });
    await openReader(h, ids[0]!, c3.id);
    expect(screen.getByText(en['reader.noNext'])).toBeTruthy();
    expect(screen.queryByTestId('edge-loading-1')).toBeNull();
    expect(screen.queryByTestId('edge1-image-1')).toBeNull();
  });

  it('settling without a user swipe does not switch chapters', async () => {
    const { h, ids, ch } = await setup();
    const [, c2] = ch(ids[0]!);
    h.settings.set('reader.showTapZonesOnOpen', false);
    await openReader(h, ids[0]!, c2!.id);
    await act(async () => {
      fireEvent(screen.getByTestId('reader-pager'), 'viewableItemsChanged', { viewableItems: [{ index: 0, item: { kind: 'edge', dir: -1 } }], changed: [] });
    });
    await act(flush);
    expect(screen.getByTestId('page-image-1').props.source.uri).toBe(`https://fake.test${c2!.url}/0.png`);
  });

  /** The webtoon list's items (the real FlashList, with its props recorded). */
  const listData = () => (jest.requireMock('@shopify/flash-list') as { lastProps: { data: unknown } }).lastProps.data as never;

  const stripScroll = async (item: object, index: number, user = true) => {
    await act(async () => {
      if (user) fireEvent(screen.getByTestId('reader-pager'), 'scrollBeginDrag', { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
      fireEvent(screen.getByTestId('reader-pager'), 'viewableItemsChanged', { viewableItems: [{ index, item }], changed: [] });
    });
    await act(flush);
    await act(flush);
  };

  it('@req RDR-15 webtoon: the chapters are one strip; scrolling the next one to the top makes it current in place', async () => {
    const { h, ids, ch } = await setup();
    const [c1, c2] = ch(ids[0]!);
    h.settings.set('reader.showTapZonesOnOpen', false);
    h.settings.set('reader.defaultMode', 'webtoon');
    h.library.saveProgress(c1!.id, { lastPageRead: 4 });
    await openReader(h, ids[0]!, c1!.id);
    // Past the transition, the next chapter's pages continue the strip (preloaded near the end).
    expect(screen.getByTestId('strip1-image-1').props.source.uri).toBe(`https://fake.test${c2!.url}/0.png`);
    const pager = screen.getByTestId('reader-pager');
    await stripScroll({ kind: 'npage', dir: 1, chapterId: c2!.id, pages: [], page: { index: 0 } }, 7);
    expect(screen.getByTestId('page-number').props.children).toBe('1 / 5');
    expect(h.library.getChapter(c1!.id)!.read).toBe(true);
    // Nothing reloaded or jumped: the same list, now with the chapter just read above.
    expect(screen.getByTestId('reader-pager')).toBe(pager);
    expect(screen.queryByTestId('reader-loading')).toBeNull();
    expect(screen.getByTestId('page-image-1').props.source.uri).toBe(`https://fake.test${c2!.url}/0.png`);
  });

  it('@req RDR-15 webtoon: scrolling back up continues at the end of the previous chapter', async () => {
    const { h, ids, ch } = await setup();
    const [c1, c2, c3] = ch(ids[0]!);
    h.settings.set('reader.showTapZonesOnOpen', false);
    h.settings.set('reader.defaultMode', 'webtoon');
    await openReader(h, ids[0]!, c2!.id);
    // Above the transition, the previous chapter's pages (loaded near the start) end the strip's top.
    const strip = () => (listData() as { kind: string; chapterId?: number; page?: { index: number } }[]).map((i) => (i.kind === 'npage' ? `${i.chapterId}:${i.page!.index}` : i.kind === 'page' ? `p${i.page!.index}` : i.kind));
    expect(strip()).toEqual([...[0, 1, 2, 3, 4].map((i) => `${c1!.id}:${i}`), 'prev', 'p0', 'p1', 'p2', 'p3', 'p4', 'next', ...[0, 1, 2, 3, 4].map((i) => `${c3!.id}:${i}`)]);
    // They arrived above without moving what's on screen.
    expect(screen.getByTestId('page-image-1').props.source.uri).toBe(`https://fake.test${c2!.url}/0.png`);
    const pager = screen.getByTestId('reader-pager');
    await stripScroll({ kind: 'npage', dir: -1, chapterId: c1!.id, pages: [], page: { index: 4 } }, 4);
    expect(screen.getByTestId('page-number').props.children).toBe('5 / 5');
    expect(screen.getByTestId('reader-pager')).toBe(pager);
    // The same strip, now read from the previous chapter: nothing left it, so nothing on screen moved.
    expect(strip()).toEqual([
      'prev',
      ...['p0', 'p1', 'p2', 'p3', 'p4'],
      'next',
      ...[0, 1, 2, 3, 4].map((i) => `${c2!.id}:${i}`),
      'join',
      ...[0, 1, 2, 3, 4].map((i) => `${c3!.id}:${i}`),
    ]);
  });

  it('webtoon: the strip settling by itself does not change chapters', async () => {
    const { h, ids, ch } = await setup();
    const [c1, c2] = ch(ids[0]!);
    h.settings.set('reader.showTapZonesOnOpen', false);
    h.settings.set('reader.defaultMode', 'webtoon');
    await openReader(h, ids[0]!, c2!.id);
    await stripScroll({ kind: 'npage', dir: -1, chapterId: c1!.id, pages: [], page: { index: 4 } }, 4, false);
    expect(screen.getByTestId('page-number').props.children).toBe('1 / 5');
  });

  it('@req RDR-15 webtoon: a neighbour not loaded yet stands in until it is, and reaching it opens that chapter', async () => {
    const { h, ids, ch } = await setup();
    const [c1, c2] = ch(ids[0]!);
    h.settings.set('reader.showTapZonesOnOpen', false);
    h.settings.set('reader.defaultMode', 'webtoon');
    h.settings.set('reader.preloadCount', 2);
    await openReader(h, ids[0]!, c1!.id);
    const data = listData() as { kind: string }[];
    expect(data.map((i) => i.kind)).toEqual(['prev', 'page', 'page', 'page', 'page', 'page', 'next', 'edge']);
    await stripScroll(data[7]!, 7);
    expect(screen.getByTestId('page-image-1').props.source.uri).toBe(`https://fake.test${c2!.url}/0.png`);
  });

  it('@req RDR-15 webtoon: a screen of room past each end lets a short neighbour page reach the top', async () => {
    const { h, ids, ch } = await setup();
    const [, c2] = ch(ids[0]!);
    h.settings.set('reader.showTapZonesOnOpen', false);
    h.settings.set('reader.defaultMode', 'webtoon');
    await openReader(h, ids[0]!, c2!.id);
    expect(screen.getByTestId('webtoon-end-space').props.style).toMatchObject({ height: 600 });
    expect(screen.getByTestId('webtoon-start-space').props.style).toMatchObject({ height: 600 });
  });
});

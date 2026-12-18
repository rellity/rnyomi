import { act, cleanup, fireEvent, screen } from '@testing-library/react-native';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { State } from 'react-native-gesture-handler';

import { ReaderScreen } from '../../features/reader/screens/ReaderScreen';
import { flush, makeServices, mockNav, renderScreen, tapAt } from '../testing/harness';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNav,
}));

const url = (n: number) => `https://fake.test/c1/${n}.png`;

async function reader(over: Record<string, unknown> = {}, before?: (h: ReturnType<typeof makeServices>, mangaId: number) => void) {
  const h = makeServices();
  const src = h.addSource('fake', { id: 'fake', name: 'Fake' });
  src.series = [{ ref: { url: '/s', title: 'Series' }, chapters: [2, 1].map((n) => ({ url: `/c${n}`, name: `Chapter ${n}`, number: n })) }];
  const id = h.series.open('fake', { url: '/s', title: 'Series' });
  await h.series.refresh(id);
  const chapters = h.library.getChapters(id).sort((a, b) => a.number - b.number);
  h.settings.set('reader.defaultMode', 'paged_ltr');
  h.settings.set('reader.showTapZonesOnOpen', false);
  for (const [k, v] of Object.entries(over)) h.settings.set(k as never, v as never);
  before?.(h, id);
  const view = await renderScreen(h, ReaderScreen, 'Reader', { mangaId: id, chapterId: chapters[0]!.id });
  await act(() => fireEvent(screen.getByTestId('reader'), 'layout', { nativeEvent: { layout: { width: 300, height: 600 } } }));
  await act(flush);
  await act(flush);
  return { h, view };
}

const pageNumber = () => screen.getByTestId('page-number').props.children as string;
const pager = () => screen.getByTestId('reader-pager');

describe('@req RDR-05 zoom: pan while zoomed, page change only past the edge', () => {
  it('double-tap zooms and locks the pager; dragging past the edge turns the page', async () => {
    await reader();
    expect(pager().props.scrollEnabled).toBe(true);
    await act(async () => fireGestureHandler(getByGestureTestId('page-zoom-1-double'), [{ x: 150, y: 300 }]));
    await act(flush);
    expect(pager().props.scrollEnabled).toBe(false);
    const pan = getByGestureTestId('page-zoom-1-pan');
    // Within the pan range: no page change.
    await act(async () =>
      fireGestureHandler(pan, [{ state: State.BEGAN }, { state: State.ACTIVE, translationX: 0 }, { translationX: -100 }, { state: State.END, translationX: -100 }]),
    );
    expect(pageNumber()).toBe('1 / 5');
    // Past the right edge by more than the overscroll: next page (LTR).
    await act(async () =>
      fireGestureHandler(pan, [{ state: State.BEGAN }, { state: State.ACTIVE, translationX: 0 }, { translationX: -400 }, { state: State.END, translationX: -400 }]),
    );
    expect(pageNumber()).toBe('2 / 5');
    // The new page isn't zoomed: swiping works again.
    expect(pager().props.scrollEnabled).toBe(true);
  });

  it('turning the page with a tap while zoomed zooms out and lets the pager swipe again', async () => {
    await reader();
    // A quick double tap on a tap zone zooms the page (the usual way to get here by accident).
    await act(async () => fireGestureHandler(getByGestureTestId('page-zoom-1-double'), [{ x: 290, y: 300 }]));
    await act(flush);
    expect(pager().props.scrollEnabled).toBe(false);
    await tapAt('page-zoom-1', 290, 300);
    expect(pageNumber()).toBe('2 / 5');
    expect(pager().props.scrollEnabled).toBe(true);
    // Coming back, page 1 is no longer zoomed either.
    await tapAt('page-zoom-2', 10, 300);
    expect(pageNumber()).toBe('1 / 5');
    expect(pager().props.scrollEnabled).toBe(true);
  });

  it('a touch that moves is a swipe, not a tap', async () => {
    await reader();
    // The gesture mock doesn't apply movement limits, so check the configured one: past 16 px a tap fails.
    expect((getByGestureTestId('page-zoom-1-tap') as unknown as { config: { maxDist?: number } }).config.maxDist).toBe(16);
    expect((getByGestureTestId('page-zoom-1-double') as unknown as { config: { maxDist?: number } }).config.maxDist).toBe(16);
  });
});

describe('@req RDR-21 stitch pages', () => {
  it('joins every N pages into one page, numbered and counted as one', async () => {
    const { h, view } = await reader({}, (h, id) => h.library.setStitch(id, { pages: 2, offset: 0 }));
    expect(pageNumber()).toBe('1 / 3'); // 5 pages: 1–2, 3–4, 5
    const first = screen.getByTestId('page-stitch-1');
    expect(screen.getByTestId('page-image-1').props.source).toMatchObject({ uri: url(0) });
    expect(screen.getByTestId('page-image-2').props.source).toMatchObject({ uri: url(1) });
    expect(first).toContainElement(screen.getByTestId('page-image-2'));
    await tapAt('page-zoom-1', 290, 300);
    expect(pageNumber()).toBe('2 / 3');
    expect(screen.getByTestId('page-stitch-3')).toBeTruthy();
    // Both slices of the shown page count as read (progress is written on leaving).
    await act(async () => view.unmount());
    expect(h.library.getChapters(1).find((c) => c.number === 1)!.lastPageRead).toBe(3);
  });

  it('an offset leaves the first pages alone, then stitches the rest', async () => {
    await reader({}, (h, id) => h.library.setStitch(id, { pages: 2, offset: 1 }));
    expect(pageNumber()).toBe('1 / 3'); // 5 pages: 1, 2–3, 4–5
    expect(screen.getByTestId('page-image-1')).toBeTruthy();
    expect(screen.queryByTestId('page-stitch-1')).toBeNull();
    await tapAt('page-zoom-1', 290, 300);
    expect(pageNumber()).toBe('2 / 3');
    expect(screen.getByTestId('page-stitch-2')).toContainElement(screen.getByTestId('page-image-3'));
  });

  it('the reader sheet saves it for the series, from off to 2 and back', async () => {
    const { h } = await reader();
    await tapAt('page-zoom-1', 150, 300);
    await act(async () => fireEvent.press(screen.getByTestId('reader-settings')));
    expect(screen.getByTestId('stitch-value').props.children).toBe('Off');
    await act(async () => fireEvent.press(screen.getByTestId('stitch-inc')));
    expect(h.library.getSeries(1)!.stitchPages).toBe(2);
    await act(async () => fireEvent.press(screen.getByTestId('stitch-inc')));
    expect(screen.getByTestId('stitch-value').props.children).toBe('3');
    expect(screen.getByTestId('stitch-offset-value').props.children).toBe('0');
    await act(async () => fireEvent.press(screen.getByTestId('stitch-offset-inc')));
    expect(h.library.getSeries(1)!.stitchOffset).toBe(1);
    await act(async () => fireEvent.press(screen.getByTestId('stitch-dec')));
    await act(async () => fireEvent.press(screen.getByTestId('stitch-dec')));
    expect(h.library.getSeries(1)!.stitchPages).toBe(0);
    expect(screen.queryByTestId('stitch-offset')).toBeNull(); // only while stitching
  });
});

describe('segmented page bar', () => {
  it('one segment per page: current, loaded and not yet loaded; tap seeks', async () => {
    await reader({ 'reader.preloadCount': 2 });
    await tapAt('page-zoom-1', 150, 300);
    // Page 1 shown, pages 2–3 preloaded, 4–5 not yet.
    expect(screen.getByTestId('page-seg-0-current')).toBeTruthy();
    expect(screen.getByTestId('page-seg-1-loaded')).toBeTruthy();
    expect(screen.getByTestId('page-seg-2-loaded')).toBeTruthy();
    expect(screen.getByTestId('page-seg-3-empty')).toBeTruthy();
    expect(screen.getByTestId('page-seg-4-empty')).toBeTruthy();
    const bar = screen.getByTestId('page-slider');
    await act(() => fireEvent(bar, 'layout', { nativeEvent: { layout: { width: 200, height: 48 } } }));
    await act(() => fireEvent(bar, 'responderGrant', { nativeEvent: { locationX: 150 } }));
    await act(flush);
    expect(screen.getByTestId('page-seg-3-current')).toBeTruthy();
    expect(screen.getByText('4 / 5')).toBeTruthy();
  });
});

describe('fullscreen hides the system bars', () => {
  it('hides them while reading, shows them with the menu and on leaving', async () => {
    const { h, view } = await reader();
    expect(h.device.barsHidden.at(-1)).toBe(true);
    await tapAt('page-zoom-1', 150, 300);
    expect(screen.queryByTestId('reader-overlay')).toBeTruthy();
    expect(h.device.barsHidden.at(-1)).toBe(false);
    await tapAt('page-zoom-1', 150, 300);
    expect(h.device.barsHidden.at(-1)).toBe(true);
    await act(async () => view.unmount());
    expect(h.device.barsHidden.at(-1)).toBe(false);
  });

  it('keeps them when fullscreen is off', async () => {
    const { h } = await reader({ 'reader.fullscreen': false });
    expect(h.device.barsHidden).not.toContain(true);
  });
});

describe('volume keys and orientation', () => {
  it('volume down/up turn pages while the overlay is hidden; invert swaps them', async () => {
    const { h } = await reader({ 'reader.volumeKeys': true });
    expect(h.device.capturing).toBe(true);
    await act(async () => h.device.press('down'));
    expect(pageNumber()).toBe('2 / 5');
    await act(async () => h.device.press('up'));
    expect(pageNumber()).toBe('1 / 5');
    await tapAt('page-zoom-1', 150, 300); // menu
    expect(h.device.capturing).toBe(false);
    await tapAt('page-zoom-1', 150, 300);
    await act(() => h.settings.set('reader.volumeKeysInvert', true));
    await act(async () => h.device.press('up'));
    expect(pageNumber()).toBe('2 / 5');
  });

  it('off by default', async () => {
    const { h } = await reader();
    expect(h.device.capturing).toBe(false);
  });

  it('locks the chosen orientation and releases it on leave', async () => {
    const { h } = await reader({ 'reader.orientation': 'landscape' });
    expect(h.device.locks).toEqual(['landscape']);
    await cleanup();
    expect(h.device.unlocked).toBe(1);
  });
});

describe('crop borders, automatic background and large pages', () => {
  it('crop borders shows only the analysed content region', async () => {
    await reader({ 'reader.cropBorders': true }, (h) =>
      h.tools.analyses.set(url(0), { width: 1000, height: 2000, crop: { left: 0.1, top: 0, right: 0.1, bottom: 0 }, background: '#FFFFFF' }),
    );
    await act(flush);
    const frame = screen.getByTestId('page-frame-1');
    expect(frame.props.style).toMatchObject({ overflow: 'hidden' });
    // 800 × 2000 content in 300 × 600 → scale 0.3: frame 240 × 600.
    expect(frame.props.style.width).toBeCloseTo(240);
    expect(frame.props.style.height).toBeCloseTo(600);
  });

  it('@req RDR-10 an animated page is left whole: no crop, no analysis', async () => {
    const { h } = await reader({ 'reader.cropBorders': true }, (h) => {
      h.images.animated.add(url(0));
      h.tools.analyses.set(url(0), { width: 1000, height: 2000, crop: { left: 0.1, top: 0, right: 0.1, bottom: 0 }, background: '#FFFFFF' });
    });
    await act(flush);
    expect(screen.queryByTestId('page-frame-1')).toBeNull();
    expect(h.tools.analyzed).not.toContain(url(0));
    expect(screen.getByTestId('page-image-1').props.source).toMatchObject({ uri: url(0) });
  });

  it('automatic background follows the current page edge', async () => {
    await reader({ 'reader.background': 'auto' }, (h) =>
      h.tools.analyses.set(url(0), { width: 1000, height: 2000, crop: { left: 0, top: 0, right: 0, bottom: 0 }, background: '#FAFAFA' }),
    );
    await act(flush);
    expect(screen.getByTestId('reader').props.style).toMatchObject({ backgroundColor: '#fff' });
  });

  it('@req ARC-04 a 720×20000 page is shown as slices', async () => {
    await reader({}, (h) => h.tools.sliceMap.set(url(0), [0, 1].map((i) => ({ uri: `file:///s/${i}.png`, width: 720, height: 2048 }))));
    await act(async () => fireEvent(screen.getByTestId('page-image-1'), 'load', { nativeEvent: { source: { width: 720, height: 20000 } } }));
    await act(flush);
    expect(screen.getByTestId('page-slices-1')).toBeTruthy();
  });
});

describe('dual-page split', () => {
  it('a landscape spread becomes two pages in reading order', async () => {
    await reader({ 'reader.dualPageSplit': 'auto' });
    await act(async () => fireEvent(screen.getByTestId('page-image-1'), 'load', { nativeEvent: { source: { width: 1600, height: 1200 } } }));
    await act(flush);
    expect(screen.getByTestId('page-zoom-1-left')).toBeTruthy();
    expect(screen.getByTestId('page-zoom-1-right')).toBeTruthy();
    expect(screen.getByTestId('page-frame-1-left')).toBeTruthy();
    // Next goes to the right half of the same page, then page 2.
    await tapAt('page-zoom-1-left', 290, 300);
    expect(pageNumber()).toBe('1 / 5');
    await tapAt('page-zoom-1-left', 290, 300);
    expect(pageNumber()).toBe('2 / 5');
  });
});

describe('filters, brightness and share', () => {
  it('grayscale/invert filter the pages; brightness and colour filter overlay them', async () => {
    const { h } = await reader();
    expect(screen.queryByTestId('reader-brightness')).toBeNull();
    await act(() => h.settings.set('reader.grayscale', true));
    await act(() => h.settings.set('reader.invert', true));
    expect(screen.getByTestId('reader-content').props.style.filter).toEqual([{ grayscale: 1 }, { invert: 1 }]);
    await act(() => h.settings.set('reader.brightness', { enabled: true, value: -50 }));
    expect(screen.getByTestId('reader-brightness').props.style).toMatchObject({ backgroundColor: '#000000', opacity: 0.5 });
    await act(() => h.settings.set('reader.colorFilter', { enabled: true, rgba: '#FFA00040', blend: 'multiply' }));
    expect(screen.getByTestId('reader-color-filter').props.style).toMatchObject({ mixBlendMode: 'multiply' });
  });

  it('share page sends the current page through the share sheet', async () => {
    const { h } = await reader();
    await tapAt('page-zoom-1', 150, 300);
    await act(async () => fireEvent.press(screen.getByTestId('reader-share')));
    await act(flush);
    expect(h.tools.shared).toEqual([{ uri: url(0), name: 'Chapter 1 – 1' }]);
  });
});

describe('@req NFR-21 secure screen', () => {
  it('incognito setting blocks screenshots only while incognito is on; always blocks', async () => {
    const { SecureScreen } = await import('../../features/shared/SecureScreen');
    const h = makeServices();
    h.settings.set('app.secureScreen', 'incognito');
    await renderScreen(h, SecureScreen, 'x', undefined);
    expect(h.device.secure).toEqual([false]);
    await act(() => h.settings.set('reader.incognito', true));
    expect(h.device.secure).toEqual([false, true]);
    await act(() => h.settings.set('reader.incognito', false));
    await act(() => h.settings.set('app.secureScreen', 'always'));
    expect(h.device.secure.at(-1)).toBe(true);
  });
});

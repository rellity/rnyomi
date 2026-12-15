import { act, fireEvent, screen } from '@testing-library/react-native';

import { SourceError } from '../../domain/sources/errors';
import { MigrateScreen } from '../../features/migrate/screens/MigrateScreen';
import en from '../../i18n/en.json';
import { flush, makeServices, mockNav, renderScreen } from '../testing/harness';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNav,
}));

const chapters = (prefix: string, numbers: number[]) => numbers.map((n) => ({ url: `/${prefix}/c${n}`, name: `Ch ${n}`, number: n }));

/** "Alpha" in the library on Old (chapters 1–3, 1–2 read, 3 half read), and on New (chapters 1–4). */
async function setup() {
  const h = makeServices();
  const oldSrc = h.addSource('old', { id: 'old', name: 'Old' });
  const newSrc = h.addSource('new', { id: 'new', name: 'New' });
  oldSrc.series = [{ ref: { url: '/alpha', title: 'Alpha' }, chapters: chapters('o', [3, 2, 1]) }];
  newSrc.series = [
    { ref: { url: '/alpha-new', title: 'Alpha' }, chapters: chapters('n', [4, 3, 2, 1]) },
    { ref: { url: '/beta', title: 'Beta' }, chapters: [] },
  ];
  const fromId = h.series.open('old', oldSrc.series[0]!.ref);
  await h.series.refresh(fromId);
  await h.series.addToLibrary(fromId);
  const old = (n: number) => h.library.getChapters(fromId).find((c) => c.number === n)!;
  h.library.setRead([old(1).id, old(2).id], true);
  h.library.setBookmark([old(2).id], true);
  h.library.saveProgress(old(3).id, { lastPageRead: 7, pageCount: 20 });
  h.library.touchHistory(old(2).id, 1_000);
  h.library.addReadDuration(old(2).id, 60_000);
  h.library.setReaderMode(fromId, 'webtoon');
  h.library.setStitch(fromId, { pages: 2, offset: 1 });
  return { h, fromId, newSrc };
}

beforeEach(() => jest.clearAllMocks());

describe('@req LIB-13 source migration', () => {
  it('carries read chapters, bookmarks, progress, history and settings by chapter number', async () => {
    const { h, fromId } = await setup();
    const toId = await h.series.migrate(fromId, { sourceId: 'new', ref: { url: '/alpha-new', title: 'Alpha' } }, { replace: true, chapters: true, settings: true });
    const ch = (n: number) => h.library.getChapters(toId).find((c) => c.number === n)!;
    expect([1, 2, 3, 4].map((n) => ch(n).read)).toEqual([true, true, false, false]);
    expect(ch(2).bookmark).toBe(true);
    expect([ch(3).lastPageRead, ch(3).pageCount]).toEqual([7, 20]);
    const to = h.library.getSeries(toId)!;
    expect(to).toMatchObject({ inLibrary: true, readerMode: 'webtoon', stitchPages: 2, stitchOffset: 1, readDurationMs: 60_000 });
    expect(h.library.getSeries(fromId)!.inLibrary).toBe(false);
    expect(h.library.history({ search: '', limit: 10, offset: 0 }).map((e) => [e.mangaId, e.chapterId])).toContainEqual([toId, ch(2).id]);
    // The new series' back catalogue is not an "update".
    expect(h.library.updates({ limit: 10, offset: 0 })).toEqual([]);
  });

  it('copy keeps the original in the library; switches leave state behind', async () => {
    const { h, fromId } = await setup();
    const toId = await h.series.migrate(fromId, { sourceId: 'new', ref: { url: '/alpha-new', title: 'Alpha' } }, { replace: false, chapters: false, settings: false });
    expect(h.library.getSeries(fromId)!.inLibrary).toBe(true);
    expect(h.library.getSeries(toId)).toMatchObject({ inLibrary: true, readerMode: null, stitchPages: 0 });
    expect(h.library.getChapters(toId).some((c) => c.read)).toBe(false);
  });

  it('changes nothing when the target cannot be fetched', async () => {
    const { h, fromId, newSrc } = await setup();
    newSrc.failNext.getChapters = new SourceError('NETWORK', 'offline');
    await expect(h.series.migrate(fromId, { sourceId: 'new', ref: { url: '/alpha-new', title: 'Alpha' } }, { replace: true, chapters: true, settings: true })).rejects.toMatchObject({ code: 'NETWORK' });
    expect(h.library.getSeries(fromId)!.inLibrary).toBe(true);
    expect(h.library.findSeries('new', '/alpha-new')?.inLibrary ?? false).toBe(false);
  });

  it('the screen searches other sources for the title, then migrates the picked series', async () => {
    const { h, fromId } = await setup();
    await renderScreen(h, MigrateScreen, 'Migrate', { mangaId: fromId });
    await flush();
    expect(screen.getByText('Now on Old')).toBeTruthy();
    expect(screen.queryByTestId('mig-old')).toBeNull(); // not its own source
    expect(screen.getByTestId('mig-new')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByTestId('mig-pick-new-/alpha-new'));
    });
    expect(screen.getByText(en['migrate.confirmTitle'])).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByTestId('mig-move'));
    });
    await flush();
    const toId = h.library.findSeries('new', '/alpha-new')!.id;
    expect(mockNav.replace).toHaveBeenCalledWith('SeriesDetails', { mangaId: toId, fromLibrary: true });
    expect(h.library.getSeries(fromId)!.inLibrary).toBe(false);
  });

  it('the screen shows a failed migration and keeps the sheet open', async () => {
    const { h, fromId, newSrc } = await setup();
    await renderScreen(h, MigrateScreen, 'Migrate', { mangaId: fromId });
    await flush();
    newSrc.failNext.getMangaDetails = new SourceError('NETWORK', 'offline');
    await act(async () => {
      fireEvent.press(screen.getByTestId('mig-pick-new-/alpha-new'));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('mig-copy'));
    });
    await flush();
    expect(screen.getByTestId('mig-error')).toBeTruthy();
    expect(mockNav.replace).not.toHaveBeenCalled();
  });
});

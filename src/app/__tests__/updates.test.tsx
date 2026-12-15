import { act, fireEvent, screen } from '@testing-library/react-native';

import { UpdatesScreen } from '../../features/updates/screens/UpdatesScreen';
import en from '../../i18n/en.json';
import { flush, makeServices, mockNav, pressHeader, renderScreen } from '../testing/harness';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNav,
}));

const DAY = 86_400_000;

/** Two library series with a back catalogue, then chapters found later by refreshes. */
async function setup() {
  const h = makeServices();
  const src = h.addSource('fake', { id: 'fake', name: 'Fake' });
  src.series = ['Alpha', 'Beta', 'Gamma'].map((title) => ({
    ref: { url: `/${title}`, title },
    chapters: [2, 1].map((n) => ({ url: `/${title}/c${n}`, name: `${title} ${n}`, number: n })),
  }));
  const ids: number[] = [];
  for (const s of src.series) {
    const id = h.series.open('fake', s.ref);
    await h.series.refresh(id);
    ids.push(id);
  }
  const [alpha, beta, gamma] = ids as [number, number, number];
  await h.series.addToLibrary(alpha);
  await h.series.addToLibrary(beta);
  // Gamma stays out of the library.
  const now = Date.now();
  h.db.run('UPDATE manga SET dateAdded = ?', [now - 10 * DAY]);
  h.db.run('UPDATE chapter SET dateFetched = ?', [now - 20 * DAY]); // the back catalogue: before joining
  const found = (mangaId: number, n: number, at: number) => {
    const c = h.library.getChapters(mangaId).find((x) => x.number === n)!;
    h.db.run('UPDATE chapter SET dateFetched = ? WHERE id = ?', [at, c.id]);
    return c.id;
  };
  const a2 = found(alpha, 2, now - 1000);
  const b2 = found(beta, 2, now - 3 * DAY);
  found(gamma, 2, now - 500); // not in the library: not an update
  h.library.notifyChanged();
  return { h, src, alpha, beta, a2, b2 };
}

beforeEach(() => jest.clearAllMocks());

describe('@req LIB-12 updates feed', () => {
  it('lists chapters found after a series joined the library, newest first', async () => {
    const { h, alpha, beta, a2, b2 } = await setup();
    expect(h.library.updates({ limit: 10, offset: 0 }).map((u) => [u.mangaId, u.chapterId])).toEqual([
      [alpha, a2],
      [beta, b2],
    ]);
    expect(h.library.updates({ limit: 1, offset: 1 }).map((u) => u.chapterId)).toEqual([b2]);
  });

  it('shows them by day, opens the chapter, and marks it read on long press', async () => {
    const { h, alpha, a2, b2 } = await setup();
    await renderScreen(h, UpdatesScreen, 'Updates', undefined);
    await flush();
    expect(screen.getByText(en['history.today'])).toBeTruthy();
    expect(screen.getByTestId(`upd-row-${a2}`)).toBeTruthy();
    expect(screen.getByTestId(`upd-row-${b2}`)).toBeTruthy();
    expect(screen.getAllByText('Chapter 2 · Alpha 2').length).toBe(1);

    await fireEvent.press(screen.getByTestId(`upd-row-${a2}`));
    expect(mockNav.navigate).toHaveBeenCalledWith('Reader', { mangaId: alpha, chapterId: a2 });

    await act(async () => {
      fireEvent(screen.getByTestId(`upd-row-${a2}`), 'longPress');
    });
    expect(h.library.getChapter(a2)!.read).toBe(true);
    expect(screen.getByText(en['updates.markedRead'])).toBeTruthy();
  });

  it('queues a download from the row', async () => {
    const { h, a2 } = await setup();
    await renderScreen(h, UpdatesScreen, 'Updates', undefined);
    await flush();
    await act(async () => {
      fireEvent.press(screen.getByTestId(`upd-download-${a2}`));
    });
    expect(h.downloadQueue.queue().map((r) => r.chapterId)).toContain(a2);
  });

  it('refreshing adds what the source added since', async () => {
    const { h, src } = await setup();
    await renderScreen(h, UpdatesScreen, 'Updates', undefined);
    await flush();
    src.series[0]!.chapters!.unshift({ url: '/Alpha/c3', name: 'Alpha 3', number: 3 });
    await act(async () => {
      pressHeader('upd-refresh');
    });
    await flush();
    expect(screen.getByText('Chapter 3 · Alpha 3')).toBeTruthy();
  });

  it('has an empty state', async () => {
    const h = makeServices();
    await renderScreen(h, UpdatesScreen, 'Updates', undefined);
    expect(screen.getByText(en['updates.empty.title'])).toBeTruthy();
  });
});

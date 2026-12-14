import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { Alert } from 'react-native';

import { CatalogueScreen } from '../../features/browse/screens/CatalogueScreen';
import { SeriesDetailsScreen } from '../../features/details/screens/SeriesDetailsScreen';
import { DownloadQueueScreen } from '../../features/downloads/screens/DownloadQueueScreen';
import en from '../../i18n/en.json';
import { flush, makeServices, mockNav, pressHeader, renderScreen } from '../testing/harness';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNav,
}));

async function setup() {
  const h = makeServices();
  const src = h.addSource('fake', { id: 'fake', name: 'Fake' });
  src.series = [{ ref: { url: '/s', title: 'Series' }, chapters: [3, 2, 1].map((n) => ({ url: `/c${n}`, name: `Chapter ${n}`, number: n })) }];
  const id = h.series.open('fake', { url: '/s', title: 'Series' });
  await h.series.refresh(id);
  const ch = () => h.library.getChapters(id).sort((a, b) => a.number - b.number);
  return { h, src, id, ch };
}

const idle = async (h: Awaited<ReturnType<typeof setup>>['h']) => {
  for (let i = 0; i < 5; i++) {
    await act(() => new Promise((r) => setTimeout(r, 5)));
    await act(() => h.downloads.idle());
  }
};

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.restoreAllMocks());

describe('@req DL-04 download from details', () => {
  it('row button downloads; the row then shows Downloaded; selection deletes', async () => {
    const { h, id, ch } = await setup();
    await renderScreen(h, SeriesDetailsScreen, 'SeriesDetails', { mangaId: id });
    await act(flush);
    const c1 = ch()[0]!;
    await fireEvent.press(screen.getByTestId(`dl-${c1.id}`));
    await idle(h);
    expect(h.downloadQueue.get(c1.id)!.state).toBe('done');
    expect(screen.queryByTestId(`dl-${c1.id}`)).toBeNull();
    expect(screen.getAllByText(new RegExp(en['details.downloaded'])).length).toBeGreaterThan(0);
    await fireEvent(screen.getByTestId(`chapter-${c1.id}`), 'longPress');
    await fireEvent.press(screen.getByTestId('sel-delete'));
    await waitFor(() => expect(h.downloadQueue.get(c1.id)).toBeNull());
    expect(screen.getByTestId(`dl-${c1.id}`)).toBeTruthy();
  });

  it('header menu queues the next N unread', async () => {
    const { h, id, ch } = await setup();
    h.downloads.pause();
    h.library.saveProgress(ch()[0]!.id, { read: true });
    await renderScreen(h, SeriesDetailsScreen, 'SeriesDetails', { mangaId: id });
    await act(flush);
    jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.[1]?.onPress?.());
    await act(() => pressHeader('download-menu'));
    expect(h.downloadQueue.queue().map((r) => r.chapterId)).toEqual([ch()[1]!.id, ch()[2]!.id]);
  });
});

describe('@req DL-08 queue screen', () => {
  it('lists by series, pauses/resumes, moves and cancels', async () => {
    const { h, ch } = await setup();
    h.downloads.pause();
    h.downloads.enqueue(ch().map((c) => c.id));
    await renderScreen(h, DownloadQueueScreen, 'DownloadQueue', undefined);
    expect(screen.getByText('Series')).toBeTruthy();
    expect(screen.getByTestId('queue-banner').props.children).toBe(en['queue.paused']);
    const [a, b, c] = ch();
    jest.spyOn(Alert, 'alert').mockImplementationOnce((_t, _m, buttons) => buttons?.[0]?.onPress?.());
    await fireEvent.press(screen.getByTestId(`queue-menu-${c!.id}`));
    expect(h.downloadQueue.queue().map((r) => r.chapterId)).toEqual([c!.id, a!.id, b!.id]);
    jest.spyOn(Alert, 'alert').mockImplementationOnce((_t, _m, buttons) => buttons?.[2]?.onPress?.());
    await fireEvent.press(screen.getByTestId(`queue-menu-${a!.id}`));
    await waitFor(() => expect(screen.queryByTestId(`queue-item-${a!.id}`)).toBeNull());
    await fireEvent.press(screen.getByTestId('queue-resume'));
    await idle(h);
    await waitFor(() => expect(screen.getByText(en['queue.empty'])).toBeTruthy());
  });
});

describe('@req DL-08 queue drag-to-reorder', () => {
  it('dragging a row down two rows moves it after them', async () => {
    const { h, ch } = await setup();
    h.downloads.pause();
    const [a, b, c] = ch();
    h.downloads.enqueue([a!.id, b!.id, c!.id]);
    await renderScreen(h, DownloadQueueScreen, 'DownloadQueue', undefined);
    await act(async () =>
      fireGestureHandler(getByGestureTestId(`queue-row-${a!.id}-drag`), [
        { state: State.BEGAN },
        { state: State.ACTIVE, translationY: 0 },
        { translationY: 120 },
        { state: State.END, translationY: 120 },
      ]),
    );
    expect(h.downloadQueue.queue().map((r) => r.chapterId)).toEqual([b!.id, c!.id, a!.id]);
  });
});

describe('@req LOC-04 local catalogue', () => {
  it('empty state explains the folder; files appear after they are added', async () => {
    const h = makeServices();
    h.db.run("UPDATE source SET pluginId = NULL WHERE id = 'local'");
    h.sources.add(h.local);
    await renderScreen(h, CatalogueScreen, 'Catalogue', { sourceId: 'local' });
    expect(await screen.findByText(en['local.empty.title'], {}, { timeout: 3000 })).toBeTruthy();
    const dir = path.join(h.tmp, 'local', 'My Comic', 'Ch 1');
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(path.join(dir, '1.png'), new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const { CatalogueScreen: Again } = await import('../../features/browse/screens/CatalogueScreen');
    screen.unmount();
    await renderScreen(h, Again, 'Catalogue', { sourceId: 'local' });
    expect(await screen.findByText('My Comic', {}, { timeout: 3000 })).toBeTruthy();
  });
});

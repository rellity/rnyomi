import { act, fireEvent, screen } from '@testing-library/react-native';

import { SourceError } from '../../domain/sources/errors';
import { SeriesDetailsScreen } from '../../features/details/screens/SeriesDetailsScreen';
import en from '../../i18n/en.json';
import { flush, makeServices, mockNav, pressHeader, renderScreen } from '../testing/harness';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNav,
}));

function setup() {
  const h = makeServices();
  const src = h.addSource('fake', { id: 'fake', name: 'Fake' });
  src.series = [
    {
      ref: { url: '/s/1', title: 'Series 1' },
      details: { title: 'Series 1', author: 'Author A', description: 'About it', genres: ['Action'], status: 'ongoing' },
      chapters: [
        { url: '/c3', name: 'Chapter 3' },
        { url: '/c2', name: 'Chapter 2' },
        { url: '/c1', name: 'Chapter 1' },
      ],
    },
  ];
  const id = h.series.open('fake', { url: '/s/1', title: 'Series 1' });
  return { h, src, id };
}

const show = async (h: ReturnType<typeof makeServices>, id: number, fromLibrary = false) => {
  await renderScreen(h, SeriesDetailsScreen, 'SeriesDetails', { mangaId: id, fromLibrary });
  await act(flush);
};

describe('@req DET-03 first open fetches', () => {
  it('renders from the DB and fills in after the automatic fetch', async () => {
    const { h, id } = setup();
    await show(h, id);
    expect(screen.getByText('Author A')).toBeTruthy();
    expect(screen.getByText('Chapter 3')).toBeTruthy();
  });
});

describe('@req DET-04 refresh failure', () => {
  it('with no data → full-screen error; with data → banner keeps content', async () => {
    const { h, src, id } = setup();
    src.failNext.getChapters = new SourceError('NETWORK');
    await show(h, id);
    expect(screen.getByText("Couldn't reach Fake")).toBeTruthy();
    expect(screen.queryByText('Chapter 3')).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByText(en['common.retry']));
      await flush();
    });
    expect(screen.getByText('Chapter 3')).toBeTruthy();
  });

  it('keeps chapters visible and shows an inline banner', async () => {
    const { h, src, id } = setup();
    await h.series.refresh(id);
    src.failNext.getChapters = new SourceError('PARSE');
    await show(h, id);
    // Already fetched, so no auto-refresh; pull to refresh instead.
    await act(async () => {
      screen.getByTestId('chapter-list').props.refreshControl.props.onRefresh();
      await flush();
    });
    expect(screen.getByText(en['error.PARSE'])).toBeTruthy();
    expect(screen.getByText('Chapter 3')).toBeTruthy();
  });
});

describe('@req DET-05 FAB label', () => {
  it('Start, Resume ch. X, Read again', async () => {
    const { h, id } = setup();
    await h.series.refresh(id);
    await show(h, id);
    expect(screen.getByTestId('fab')).toHaveTextContent('Start', { exact: false }); // after the play icon
    const [c3, , c1] = h.library.getChapters(id);
    await act(async () => h.library.setRead([c1!.id], true));
    expect(screen.getByTestId('fab')).toHaveTextContent('Resume ch. 2', { exact: false }); // after the play icon
    await act(async () => h.library.setSeriesRead([id], true));
    expect(screen.getByTestId('fab')).toHaveTextContent('Read again', { exact: false }); // after the play icon
    void c3;
  });
});

describe('@req DET-01 per-series sort and default', () => {
  it('per-series overrides global; NULL falls back; Set as default writes global', async () => {
    const { h, id } = setup();
    await h.series.refresh(id);
    await show(h, id);
    const order = () => screen.getAllByText(/^Chapter \d$/).map((n) => n.props.children.join?.('') ?? n.props.children);
    expect(order()).toEqual(['Chapter 3', 'Chapter 2', 'Chapter 1']);
    await act(async () => pressHeader('chapter-sheet'));
    await act(async () => {
      fireEvent.press(screen.getByTestId('chapter-sort-number'));
    });
    expect(h.library.getSeries(id)!.chapterSort).toEqual({ by: 'number', desc: false });
    expect(h.settings.get('details.chapterSort')).toEqual({ by: 'source', desc: false });
    await act(async () => {
      fireEvent.press(screen.getByText(en['details.setDefault']));
    });
    expect(h.settings.get('details.chapterSort')).toEqual({ by: 'number', desc: false });
    expect(h.library.getSeries(id)!.chapterSort).toBeNull();
  });
});

describe('@req DET-06 add to library', () => {
  it('adds and shows the duplicate-title hint', async () => {
    const { h, id } = setup();
    h.addSource('other', { id: 'other', name: 'Other' });
    const dup = h.series.open('other', { url: '/x', title: 'series 1' });
    h.library.setInLibrary([dup], true);
    await show(h, id);
    await act(async () => {
      fireEvent.press(screen.getByTestId('library-toggle'));
      await flush();
    });
    expect(h.library.getSeries(id)!.inLibrary).toBe(true);
    expect(screen.getByText('You already have “series 1” from Other')).toBeTruthy();
  });
});

describe('@req DET-02 mark previous read from selection', () => {
  it('marks earlier chapters in reading order', async () => {
    const { h, id } = setup();
    await h.series.refresh(id);
    await show(h, id);
    const c2 = h.library.getChapters(id).find((c) => c.url === '/c2')!;
    await act(async () => {
      fireEvent(screen.getByTestId(`chapter-${c2.id}`), 'longPress');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('sel-previous'));
    });
    const read = h.library.getChapters(id).filter((c) => c.read).map((c) => c.url);
    expect(read).toEqual(['/c1']);
  });
});

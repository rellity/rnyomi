import { act, fireEvent, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { CategoryError } from '../../domain/library/types';
import { SeriesDetailsScreen } from '../../features/details/screens/SeriesDetailsScreen';
import { CategoriesScreen } from '../../features/library/screens/CategoriesScreen';
import { LibraryScreen } from '../../features/library/screens/LibraryScreen';
import en from '../../i18n/en.json';
import { flush, makeServices, mockNav, pressHeader, renderScreen } from '../testing/harness';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNav,
}));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(async () => undefined), ImpactFeedbackStyle: { Medium: 'medium' } }));

const allIgnore = { downloaded: 'ignore', unread: 'ignore', started: 'ignore', bookmarked: 'ignore', completed: 'ignore' } as const;

/** Library: Alpha (3 chapters), Beta (1), Gamma (2), all from one source. */
async function setup() {
  const h = makeServices();
  const src = h.addSource('fake', { id: 'fake', name: 'Fake' });
  src.series = [
    ['Alpha', 3],
    ['Beta', 1],
    ['Gamma', 2],
  ].map(([title, n]) => ({
    ref: { url: `/${title}`, title: String(title) },
    chapters: Array.from({ length: Number(n) }, (_, i) => ({ url: `/${title}/c${i}`, name: `c${i}`, number: i + 1 })),
  }));
  const ids: Record<string, number> = {};
  for (const s of src.series) {
    const id = h.series.open('fake', s.ref);
    await h.series.refresh(id);
    await h.series.addToLibrary(id);
    ids[s.ref.title] = id;
  }
  return { h, ids: ids as { Alpha: number; Beta: number; Gamma: number } };
}

const titles = (h: ReturnType<typeof makeServices>, category?: number) =>
  h.library.library({ sort: { by: 'title', desc: false }, filter: allIgnore, sources: [], search: '', category }).map((i) => i.title);

beforeEach(() => jest.clearAllMocks());

describe('@req LIB-14 library categories', () => {
  it('creates, renames, orders and deletes categories; names are unique and not empty', async () => {
    const { h } = await setup();
    const reading = h.library.createCategory('  Reading  ');
    const done = h.library.createCategory('Done');
    expect(() => h.library.createCategory('reading')).toThrow(CategoryError);
    expect(() => h.library.createCategory('   ')).toThrow(expect.objectContaining({ reason: 'empty' }));
    expect(() => h.library.renameCategory(done, 'READING')).toThrow(expect.objectContaining({ reason: 'duplicate' }));
    h.library.renameCategory(reading, 'Reading now');
    h.library.moveCategory(done, -1);
    h.library.moveCategory(done, -1); // already first
    expect(h.library.categories().map((c) => c.name)).toEqual(['Done', 'Reading now']);
    h.library.deleteCategory(done);
    expect(h.library.categories().map((c) => c.name)).toEqual(['Reading now']);
  });

  it('filters the library by category, with Default for series in none, and counts', async () => {
    const { h, ids } = await setup();
    const reading = h.library.createCategory('Reading');
    const later = h.library.createCategory('Later');
    h.library.setSeriesCategories([ids.Alpha, ids.Beta], [reading]);
    h.library.setSeriesCategories([ids.Beta], [reading, later]);
    expect(titles(h, reading)).toEqual(['Alpha', 'Beta']);
    expect(titles(h, later)).toEqual(['Beta']);
    expect(titles(h, 0)).toEqual(['Gamma']);
    expect(titles(h)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(h.library.categories().map((c) => [c.name, c.count])).toEqual([
      ['Reading', 2],
      ['Later', 1],
    ]);
    expect(h.library.uncategorizedCount()).toBe(1);
    expect(h.library.seriesCategories(ids.Beta)).toEqual([reading, later].sort((a, b) => a - b));
    h.library.deleteCategory(reading);
    expect(titles(h, 0)).toEqual(['Alpha', 'Gamma']);
  });

  it('the library shows a tab per category and sorts each on its own', async () => {
    const { h, ids } = await setup();
    const reading = h.library.createCategory('Reading');
    h.library.setSeriesCategories([ids.Alpha, ids.Gamma], [reading]);
    await renderScreen(h, LibraryScreen, 'Library', undefined);
    await flush();
    // Default first (Beta is in no category), then Reading.
    expect(screen.getByTestId('lib-tab-0')).toBeTruthy();
    expect(screen.queryByTestId(`lib-item-${ids.Alpha}`)).toBeNull();
    expect(screen.getByTestId(`lib-item-${ids.Beta}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`lib-tab-${reading}`));
    expect(screen.getByTestId(`lib-item-${ids.Alpha}`)).toBeTruthy();
    expect(screen.queryByTestId(`lib-item-${ids.Beta}`)).toBeNull();

    // Sorting on the Reading tab changes that category's sort, not the library's.
    await act(async () => {
      pressHeader('lib-sheet');
    });
    await fireEvent.press(screen.getByText(en['library.tab.sort']));
    expect(screen.getByText('Sorting “Reading”')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('lib-sort-totalChapters'));
    expect(h.library.categories()[0]!.sort).toEqual({ by: 'totalChapters', desc: false });
    expect(h.settings.get('library.sort')).toEqual({ by: 'title', desc: false });
  });

  it('selected series get categories from the picker', async () => {
    const { h, ids } = await setup();
    const reading = h.library.createCategory('Reading');
    await renderScreen(h, LibraryScreen, 'Library', undefined);
    await flush();
    await act(async () => {
      fireEvent(screen.getByTestId(`lib-item-${ids.Alpha}`), 'longPress');
    });
    await fireEvent.press(screen.getByTestId('lib-sel-categories'));
    await act(async () => {
      fireEvent(screen.getByTestId(`cat-pick-${reading}`), 'valueChange', true);
    });
    await fireEvent.press(screen.getByTestId('cat-pick-save'));
    expect(h.library.seriesCategories(ids.Alpha)).toEqual([reading]);
  });

  it('the manage screen adds, rejects duplicates, reorders and deletes', async () => {
    const { h } = await setup();
    await renderScreen(h, CategoriesScreen, 'Categories', undefined);
    expect(screen.getByText(en['categories.empty.title'])).toBeTruthy();
    const add = async (name: string) => {
      await act(async () => {
        pressHeader('cat-add');
      });
      await fireEvent.changeText(screen.getByTestId('cat-name'), name);
      await act(async () => {
        fireEvent.press(screen.getByTestId('cat-save'));
      });
    };
    await add('Reading');
    await add('Done');
    await add('done');
    expect(screen.getByTestId('cat-error')).toBeTruthy();
    expect(screen.getByText(en['categories.error.duplicate'])).toBeTruthy();
    const [a, b] = h.library.categories();
    await act(async () => {
      fireEvent.press(screen.getByTestId(`cat-up-${b!.id}`));
    });
    expect(h.library.categories().map((c) => c.name)).toEqual(['Done', 'Reading']);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => buttons?.find((x) => x.style === 'destructive')?.onPress?.());
    await act(async () => {
      fireEvent.press(screen.getByTestId(`cat-delete-${a!.id}`));
    });
    expect(h.library.categories().map((c) => c.name)).toEqual(['Done']);
    alert.mockRestore();
  });

  it('adding a series to the library asks for its categories once some exist', async () => {
    const { h, ids } = await setup();
    h.library.setInLibrary([ids.Beta], false);
    h.library.createCategory('Reading');
    await renderScreen(h, SeriesDetailsScreen, 'SeriesDetails', { mangaId: ids.Beta });
    await flush();
    await act(async () => {
      await fireEvent.press(screen.getByTestId('library-toggle'));
    });
    await flush();
    expect(screen.getByText(en['categories.pickTitle_one'])).toBeTruthy();
  });

  it('migration with series settings keeps its categories', async () => {
    const { h, ids } = await setup();
    const reading = h.library.createCategory('Reading');
    h.library.setSeriesCategories([ids.Alpha], [reading]);
    const other = h.series.open('fake', { url: '/Gamma', title: 'Gamma' });
    h.library.copyState(ids.Alpha, other, { chapters: false, settings: true });
    expect(h.library.seriesCategories(other)).toEqual([reading]);
  });
});

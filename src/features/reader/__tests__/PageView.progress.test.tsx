import { act, render, screen } from '@testing-library/react-native';

import type { PageProgress, ReaderPage } from '../../../domain/reader/pages';
import { initI18n } from '../../../i18n';
import { PageView } from '../components/PageView';

initI18n('en');

const page: ReaderPage = { kind: 'remote', index: 2, info: { index: 2, pageUrl: 'mihon:["/p/3",null]' } } as ReaderPage;

function progressStore(start: number | null) {
  let value = start;
  const listeners = new Set<() => void>();
  const store: PageProgress & { set(v: number): void } = {
    get: () => value,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    set: (v) => {
      value = v;
      listeners.forEach((l) => l());
    },
  };
  return store;
}

describe('page load progress', () => {
  it('spins until progress is known, then reports it on a filling ring', async () => {
    const progress = progressStore(null);
    await render(<PageView page={page} load={() => new Promise(() => {})} progress={progress} width={400} height={800} webtoon={false} scaleType="fit_screen" sourceName="MangaDex" pageNumber={3} />);
    const loading = screen.getByTestId('page-loading-3');
    expect(loading.props.accessibilityLabel).toContain('3');
    expect(loading.props.accessibilityValue).toBeUndefined();
    await act(async () => progress.set(0.42));
    expect(screen.getByTestId('page-loading-3').props.accessibilityValue).toEqual({ min: 0, max: 100, now: 42 });
    await act(async () => progress.set(1));
    expect(screen.getByTestId('page-loading-3').props.accessibilityValue).toEqual({ min: 0, max: 100, now: 100 });
  });
});

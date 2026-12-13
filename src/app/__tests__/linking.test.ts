import { getStateFromPath } from '@react-navigation/native';

import { linking } from '../navigation/RootNavigator';

const parse = (path: string) => getStateFromPath(path, linking.config);

describe('deep links (docs/spec/02-architecture.md §7)', () => {
  it('rnyomi://series?source=…&url=… opens series details with both params', () => {
    const state = parse('series?source=test.example%2Fen&url=%2Fseries%2Fstar-voyage');
    const route = state?.routes[state.routes.length - 1];
    expect(route?.name).toBe('SeriesDetails');
    expect(route?.params).toEqual({ source: 'test.example/en', url: '/series/star-voyage' });
  });

  it('rnyomi://add-repo?url=… opens the add-repo screen', () => {
    const state = parse('add-repo?url=https%3A%2F%2Frepo.test%2Findex.json');
    const route = state?.routes[state.routes.length - 1];
    expect(route?.name).toBe('AddRepo');
    expect(route?.params).toEqual({ url: 'https://repo.test/index.json' });
  });

  it('tab paths resolve inside Tabs', () => {
    const state = parse('history');
    expect(state?.routes[0]?.name).toBe('Tabs');
    expect(state?.routes[0]?.state?.routes[0]?.name).toBe('History');
  });
});

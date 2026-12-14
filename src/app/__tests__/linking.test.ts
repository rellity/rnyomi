import { getStateFromPath } from '@react-navigation/native';

import { linking } from '../navigation/RootNavigator';
import { shareToDeepLink, withShareLinks } from '../navigation/shareLinks';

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

describe('@req ARC-06 shared and viewed web links', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Linking } = require('react-native') as typeof import('react-native');
  type Native = NonNullable<Parameters<typeof withShareLinks>[1]> extends () => infer M ? M : never;

  function fakeNative(initial: string | null) {
    let onShare: ((e: { url: string }) => void) | null = null;
    const mod = {
      getInitialShare: () => initial,
      addListener: (_: string, fn: (e: { url: string }) => void) => {
        onShare = fn;
        return { remove: () => (onShare = null) };
      },
    } as unknown as Native;
    return { mod, share: (url: string) => onShare?.({ url }), listening: () => onShare !== null };
  }

  it('a shared URL opens the Open link screen with the URL', () => {
    const state = parse(shareToDeepLink('https://mock.test/series/1?a=b').replace('rnyomi://', ''));
    const route = state?.routes[state.routes.length - 1];
    expect(route?.name).toBe('OpenLink');
    expect(route?.params).toEqual({ url: 'https://mock.test/series/1?a=b' });
  });

  it('cold start prefers the shared link, then the app link', async () => {
    const withShare = withShareLinks(linking, () => fakeNative('https://mock.test/s').mod);
    expect(await withShare.getInitialURL?.()).toBe(shareToDeepLink('https://mock.test/s'));

    jest.spyOn(Linking, 'getInitialURL').mockResolvedValueOnce('rnyomi://history');
    const none = withShareLinks(linking, () => fakeNative(null).mod);
    expect(await none.getInitialURL?.()).toBe('rnyomi://history');

    jest.spyOn(Linking, 'getInitialURL').mockResolvedValueOnce('https://mock.test/v');
    const noNative = withShareLinks(linking, () => null);
    expect(await noNative.getInitialURL?.()).toBe(shareToDeepLink('https://mock.test/v'));
  });

  it('later shares reach the navigator once, and unsubscribe stops them', () => {
    const remove = jest.fn();
    let urlFn: ((e: { url: string }) => void) | null = null;
    jest.spyOn(Linking, 'addEventListener').mockImplementation(((_: string, fn: (e: { url: string }) => void) => {
      urlFn = fn;
      return { remove };
    }) as never);
    const native = fakeNative(null);
    const opts = withShareLinks(linking, () => native.mod);
    const got: string[] = [];
    const stop = opts.subscribe?.((u) => got.push(u));
    native.share('https://mock.test/a');
    urlFn!({ url: 'https://mock.test/a' }); // the same VIEW intent, already reported natively
    urlFn!({ url: 'rnyomi://library' });
    expect(got).toEqual([shareToDeepLink('https://mock.test/a'), 'rnyomi://library']);
    (stop as () => void)();
    expect(remove).toHaveBeenCalled();
    expect(native.listening()).toBe(false);
  });
});

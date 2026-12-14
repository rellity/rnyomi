import { NativeWorkPort } from '../NativeWorkPort';
import { setRnyomiNativeForTests, type RnyomiNativeModule } from '../RnyomiNative';

afterEach(() => setRnyomiNativeForTests(undefined));

describe('NativeWorkPort', () => {
  it('without the native module, start() reports false and the rest is a no-op', () => {
    setRnyomiNativeForTests(null);
    const p = new NativeWorkPort(() => 'Channel');
    expect(p.start({ title: 'x' })).toBe(false);
    expect(() => {
      p.update({ title: 'y' });
      p.stop();
      p.notice(null);
      p.onAction(() => undefined)();
    }).not.toThrow();
  });

  it('forwards to the module and delivers actions', () => {
    const listeners: ((e: { id: string }) => void)[] = [];
    const calls: unknown[] = [];
    const m = {
      setWorkChannelName: (n: string) => calls.push(['channel', n]),
      startWork: (s: unknown) => (calls.push(['start', s]), true),
      updateWork: (s: unknown) => calls.push(['update', s]),
      stopWork: () => calls.push(['stop']),
      noticeWork: (s: unknown) => calls.push(['notice', s]),
      addListener: (_e: string, fn: (e: { id: string }) => void) => (listeners.push(fn), { remove: () => calls.push(['removed']) }),
    } as unknown as RnyomiNativeModule;
    setRnyomiNativeForTests(m);
    const p = new NativeWorkPort(() => 'Downloads');
    const got: string[] = [];
    const off = p.onAction((id) => got.push(id));
    expect(p.start({ title: 'a' })).toBe(true);
    p.update({ title: 'b' });
    p.stop();
    p.notice({ title: 'paused' });
    p.notice(null);
    listeners[0]!({ id: 'pause' });
    off();
    expect(got).toEqual(['pause']);
    expect(calls).toEqual([['channel', 'Downloads'], ['start', { title: 'a' }], ['update', { title: 'b' }], ['stop'], ['notice', { title: 'paused' }], ['notice', null], ['removed']]);
  });
});

describe('appVisibility', () => {
  it('maps AppState to visible / hidden', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { AppState } = require('react-native') as typeof import('react-native');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { appVisibility } = require('../appVisibility') as typeof import('../appVisibility');
    let handler: ((s: string) => void) | null = null;
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (s: string) => void) => {
      handler = fn;
      return { remove };
    }) as never);
    const seen: boolean[] = [];
    const off = appVisibility.subscribe((v) => seen.push(v));
    handler!('background');
    handler!('active');
    off();
    expect(seen).toEqual([false, true]);
    expect(remove).toHaveBeenCalled();
    expect(typeof appVisibility.visible()).toBe('boolean');
  });
});

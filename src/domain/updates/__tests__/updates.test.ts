import { AppUpdater, compareVersions, UpdateService, type Release } from '../updates';

const release = (version: string): Release => ({ version, name: `v${version}`, notes: '', url: 'u', apkUrl: 'a' });

describe('@req SET-05 version comparison', () => {
  it.each([
    ['0.2.0', '0.1.0', 1],
    ['0.1.0', '0.1.0', 0],
    ['v0.1.1', '0.1.0', 1],
    ['0.10.0', '0.9.9', 1],
    ['1.0', '1.0.0', 0],
    ['1.0.0-beta.1', '1.0.0', -1],
    ['1.0.0-beta.10', '1.0.0-beta.2', 1],
    ['garbage', '0.0.1', -1],
  ])('%s vs %s', (a, b, sign) => {
    expect(Math.sign(compareVersions(a, b))).toBe(sign);
  });

  it('offers only a newer release', async () => {
    expect(await new UpdateService('0.1.0', async () => release('0.2.0')).check()).toEqual({ kind: 'update', current: '0.1.0', release: release('0.2.0') });
    expect(await new UpdateService('0.2.0', async () => release('0.2.0')).check()).toEqual({ kind: 'current', current: '0.2.0', latest: '0.2.0' });
    expect(await new UpdateService('0.3.0', async () => release('0.2.0')).check()).toMatchObject({ kind: 'current' });
    expect(await new UpdateService('0.1.0', async () => null).check()).toEqual({ kind: 'current', current: '0.1.0', latest: null });
  });
});

describe('@req SET-06 installing a release in the app', () => {
  function installer(fail?: Error) {
    const calls: string[] = [];
    let progress: ((p: number) => void) | null = null;
    let finish: (() => void) | null = null;
    const api = {
      calls,
      progress: (p: number) => progress?.(p),
      finish: () => finish?.(),
      download: (url: string, version: string, onProgress: (p: number) => void) => {
        calls.push(`download ${url} ${version}`);
        progress = onProgress;
        return new Promise<string>((resolve, reject) => {
          finish = () => (fail ? reject(fail) : resolve(`/cache/updates/rnyomi-${version}.apk`));
        });
      },
      install: async (file: string) => void calls.push(`install ${file}`),
      cleanup: async () => void calls.push('cleanup'),
    };
    return api;
  }
  const rel = (v: string, apk: string | null = `https://x/rnyomi-${v}.apk`): Release => ({ version: v, name: v, notes: '', url: `https://x/tag/v${v}`, apkUrl: apk });

  it('downloads with progress, then opens the system installer; a second install reuses the file', async () => {
    const i = installer();
    const u = new AppUpdater(i, jest.fn());
    const states: string[] = [];
    u.subscribe(() => states.push(JSON.stringify(u.getState())));
    const done = u.install(rel('0.3.0'));
    i.progress(0.004); // below a whole percent: no re-render
    i.progress(0.5);
    i.progress(0.5);
    i.finish();
    await done;
    expect(i.calls).toEqual(['download https://x/rnyomi-0.3.0.apk 0.3.0', 'install /cache/updates/rnyomi-0.3.0.apk']);
    expect(states.map((s) => JSON.parse(s))).toEqual([
      { kind: 'downloading', version: '0.3.0', progress: 0 },
      { kind: 'downloading', version: '0.3.0', progress: 0.5 },
      { kind: 'ready', version: '0.3.0' },
    ]);
    await u.install(rel('0.3.0'));
    expect(i.calls.slice(2)).toEqual(['install /cache/updates/rnyomi-0.3.0.apk']);
  });

  it('a failed download ends in the failed state, and can be retried', async () => {
    const i = installer(new Error('HTTP 404'));
    const u = new AppUpdater(i, jest.fn());
    const done = u.install(rel('0.3.0'));
    i.finish();
    await done;
    expect(u.getState()).toMatchObject({ kind: 'failed', version: '0.3.0' });
    const again = u.install(rel('0.3.0'));
    expect(u.getState()).toMatchObject({ kind: 'downloading' });
    i.finish();
    await again;
    expect(i.calls.filter((c) => c.startsWith('download'))).toHaveLength(2);
  });

  it('opens the browser without an installer or an APK asset', async () => {
    const open = jest.fn();
    await new AppUpdater(null, open).install(rel('0.3.0'));
    await new AppUpdater(installer(), open).install(rel('0.3.0', null));
    expect(open.mock.calls).toEqual([['https://x/rnyomi-0.3.0.apk'], ['https://x/tag/v0.3.0']]);
  });

  it('ignores a second install while downloading', async () => {
    const i = installer();
    const u = new AppUpdater(i, jest.fn());
    const first = u.install(rel('0.3.0'));
    await u.install(rel('0.3.0'));
    i.finish();
    await first;
    expect(i.calls.filter((c) => c.startsWith('download'))).toHaveLength(1);
  });
});

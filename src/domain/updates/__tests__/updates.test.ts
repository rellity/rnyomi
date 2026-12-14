import { compareVersions, UpdateService, type Release } from '../updates';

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

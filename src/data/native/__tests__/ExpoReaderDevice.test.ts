import * as capture from 'expo-screen-capture';
import * as orientation from 'expo-screen-orientation';
import { Orientation, OrientationLock } from 'expo-screen-orientation';

import { ExpoReaderDevice } from '../ExpoReaderDevice';
import { setRnyomiNativeForTests, type RnyomiNativeModule } from '../RnyomiNative';

jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: jest.fn(async () => undefined),
  allowScreenCaptureAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-screen-orientation', () => ({
  ...jest.requireActual('expo-screen-orientation'),
  getOrientationAsync: jest.fn(async () => 4),
  lockAsync: jest.fn(async () => undefined),
  unlockAsync: jest.fn(async () => undefined),
}));

afterEach(() => setRnyomiNativeForTests(undefined));

describe('ExpoReaderDevice', () => {
  it('volume keys: enabled while captured, released on stop; no-op without the module', () => {
    const enabled: boolean[] = [];
    let fire: ((e: { key: 'up' | 'down' }) => void) | null = null;
    const remove = jest.fn();
    setRnyomiNativeForTests({
      setVolumeKeysEnabled: (on: boolean) => enabled.push(on),
      addListener: (_: string, fn: (e: { key: 'up' | 'down' }) => void) => {
        fire = fn;
        return { remove };
      },
    } as unknown as RnyomiNativeModule);
    const keys: string[] = [];
    const stop = new ExpoReaderDevice().captureVolumeKeys((k) => keys.push(k));
    fire!({ key: 'down' });
    stop();
    expect(keys).toEqual(['down']);
    expect(enabled).toEqual([true, false]);
    expect(remove).toHaveBeenCalled();

    setRnyomiNativeForTests(null);
    expect(() => new ExpoReaderDevice().captureVolumeKeys(() => undefined)()).not.toThrow();
  });

  it('orientation: fixed locks, lock-to-current, system does nothing, failures are ignored', async () => {
    const d = new ExpoReaderDevice();
    await d.lockOrientation('system');
    expect(orientation.lockAsync).not.toHaveBeenCalled();
    await d.lockOrientation('portrait');
    expect(orientation.lockAsync).toHaveBeenLastCalledWith(OrientationLock.PORTRAIT);
    await d.lockOrientation('landscape');
    expect(orientation.lockAsync).toHaveBeenLastCalledWith(OrientationLock.LANDSCAPE);
    (orientation.getOrientationAsync as jest.Mock).mockResolvedValueOnce(Orientation.LANDSCAPE_RIGHT);
    const unlock = await d.lockOrientation('locked');
    expect(orientation.lockAsync).toHaveBeenLastCalledWith(OrientationLock.LANDSCAPE_RIGHT);
    unlock();
    expect(orientation.unlockAsync).toHaveBeenCalled();
    (orientation.lockAsync as jest.Mock).mockRejectedValueOnce(new Error('denied'));
    const noop = await d.lockOrientation('portrait');
    expect(noop()).toBeUndefined();
  });

  it('@req NFR-21 secure flag uses one keyed capture lock', () => {
    const d = new ExpoReaderDevice();
    d.setSecure(true);
    d.setSecure(false);
    expect(capture.preventScreenCaptureAsync).toHaveBeenCalledWith('rnyomi.secure');
    expect(capture.allowScreenCaptureAsync).toHaveBeenCalledWith('rnyomi.secure');
  });
});

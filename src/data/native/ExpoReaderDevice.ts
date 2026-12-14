import { allowScreenCaptureAsync, preventScreenCaptureAsync } from 'expo-screen-capture';
import { getOrientationAsync, lockAsync, Orientation, OrientationLock, unlockAsync } from 'expo-screen-orientation';

import type { OrientationSetting, ReaderDevice } from '../../domain/reader/device';
import { rnyomiNative } from './RnyomiNative';

const LOCK_OF: Record<Orientation, OrientationLock> = {
  [Orientation.UNKNOWN]: OrientationLock.DEFAULT,
  [Orientation.PORTRAIT_UP]: OrientationLock.PORTRAIT_UP,
  [Orientation.PORTRAIT_DOWN]: OrientationLock.PORTRAIT_DOWN,
  [Orientation.LANDSCAPE_LEFT]: OrientationLock.LANDSCAPE_LEFT,
  [Orientation.LANDSCAPE_RIGHT]: OrientationLock.LANDSCAPE_RIGHT,
};

const SECURE_KEY = 'rnyomi.secure';

/** ReaderDevice over expo-screen-orientation, expo-screen-capture and the rnyomi native module. */
export class ExpoReaderDevice implements ReaderDevice {
  captureVolumeKeys(onKey: (key: 'up' | 'down') => void): () => void {
    const m = rnyomiNative();
    if (!m) return () => undefined;
    m.setVolumeKeysEnabled(true);
    const sub = m.addListener('onVolumeKey', (e) => onKey(e.key));
    return () => {
      sub.remove();
      m.setVolumeKeysEnabled(false);
    };
  }

  async lockOrientation(o: OrientationSetting): Promise<() => void> {
    if (o === 'system') return () => undefined;
    try {
      const lock =
        o === 'portrait' ? OrientationLock.PORTRAIT : o === 'landscape' ? OrientationLock.LANDSCAPE : LOCK_OF[await getOrientationAsync()];
      await lockAsync(lock);
    } catch {
      return () => undefined;
    }
    return () => void unlockAsync().catch(() => undefined);
  }

  setSystemBarsHidden(hidden: boolean): void {
    void rnyomiNative()?.setSystemBarsHidden?.(hidden).catch(() => undefined);
  }

  setSecure(on: boolean): void {
    void (on ? preventScreenCaptureAsync(SECURE_KEY) : allowScreenCaptureAsync(SECURE_KEY)).catch(() => undefined);
  }
}

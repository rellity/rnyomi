/** Device features the reader uses, behind a port so features stay platform-free. */
export type OrientationSetting = 'system' | 'portrait' | 'landscape' | 'locked';

export interface ReaderDevice {
  /** Captures volume keys while enabled; returns the release function. */
  captureVolumeKeys(onKey: (key: 'up' | 'down') => void): () => void;
  /** reader.orientation; resolves to the release (unlock) function. */
  lockOrientation(o: OrientationSetting): Promise<() => void>;
  /** NFR-21: blocks screenshots and the recents thumbnail while on. */
  setSecure(on: boolean): void;
  /** reader.fullscreen: hides the status and navigation bars (an edge swipe shows them briefly). */
  setSystemBarsHidden(hidden: boolean): void;
}

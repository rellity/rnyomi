import { requireOptionalNativeModule, type EventSubscription } from 'expo';

import type { DeviceLogs } from '../../domain/logs/types';

/** State of the background-work notification (DL-02, LIB-09). */
export interface WorkNotice {
  title: string;
  text?: string;
  progress?: number;
  max?: number;
  indeterminate?: boolean;
  actions?: { id: string; label: string }[];
}

export interface ImageAnalysis {
  width: number;
  height: number;
  /** Fractions of width/height to trim on each side (0 = none). */
  crop: { left: number; top: number; right: number; bottom: number };
  /** Average edge colour, `#RRGGBB`. */
  background: string;
}

export interface ImageSlice {
  uri: string;
  width: number;
  height: number;
}


/** The Kotlin module in modules/rnyomi-native. */
export interface RnyomiNativeModule {
  startWork(state: WorkNotice): boolean;
  updateWork(state: WorkNotice): void;
  noticeWork(state: WorkNotice | null): void;
  stopWork(): void;
  isWorkRunning(): boolean;
  setWorkChannelName(name: string): void;
  setVolumeKeysEnabled(enabled: boolean): void;
  /** LIB-11: schedules the periodic library refresh; hours 0 cancels it. */
  scheduleLibraryRefresh?(hours: number, wifiOnly: boolean, charging: boolean): boolean;
  notifyLibraryUpdates?(title: string, text: string, channelName: string): void;
  /** Hides or shows the status and navigation bars (reader fullscreen). */
  setSystemBarsHidden?(hidden: boolean): Promise<boolean>;
  analyzeImage(uri: string): Promise<ImageAnalysis>;
  sliceImage(uri: string, outDir: string, maxSide: number): Promise<ImageSlice[]>;
  descrambleImage(uri: string, outUri: string, cols: number, rows: number, order: number[]): Promise<string>;
  getInitialShare(): string | null;
  /** On-device logs (SET-04). */
  appendLog(level: string, message: string): void;
  readLogs(): Promise<DeviceLogs>;
  clearLogs(): Promise<void>;
  addListener(event: 'onWorkAction', fn: (e: { id: string }) => void): EventSubscription;
  addListener(event: 'onVolumeKey', fn: (e: { key: 'up' | 'down' }) => void): EventSubscription;
  addListener(event: 'onShare', fn: (e: { url: string }) => void): EventSubscription;
}

let override: RnyomiNativeModule | null | undefined;

/** null when the native module is not in this build (tests, web, Expo Go). */
export function rnyomiNative(): RnyomiNativeModule | null {
  if (override !== undefined) return override;
  return requireOptionalNativeModule<RnyomiNativeModule>('RnyomiNative');
}

/** Tests: replace the module (null = absent). Pass undefined to restore. */
export function setRnyomiNativeForTests(m: RnyomiNativeModule | null | undefined): void {
  override = m;
}

import { PermissionsAndroid, Platform } from 'react-native';

import type { RefreshSchedulePort } from '../../domain/library/scheduledRefresh';
import { rnyomiNative } from './RnyomiNative';

/** LIB-11 over the native periodic job. Without the native module (tests, Expo Go) nothing is scheduled. */
export class NativeRefreshSchedule implements RefreshSchedulePort {
  private askedPermission = false;

  constructor(private readonly channelName: () => string) {}

  schedule(hours: number, wifiOnly: boolean, charging: boolean): boolean {
    const m = rnyomiNative();
    if (!m?.scheduleLibraryRefresh) return false;
    if (hours > 0) this.askNotifications();
    return m.scheduleLibraryRefresh(hours, wifiOnly, charging);
  }

  notify(title: string, text: string): void {
    rnyomiNative()?.notifyLibraryUpdates?.(title, text, this.channelName());
  }

  /** Android 13+: the "new chapters" notification needs POST_NOTIFICATIONS. Asked once, when the schedule is on. */
  private askNotifications(): void {
    if (this.askedPermission || Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
    this.askedPermission = true;
    void PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => undefined);
  }
}

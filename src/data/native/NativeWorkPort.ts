import { PermissionsAndroid, Platform } from 'react-native';

import type { WorkNoticeState, WorkPort } from '../../domain/work/BackgroundWork';
import { rnyomiNative } from './RnyomiNative';

/**
 * WorkPort over the native foreground service. Without the native module
 * (tests, Expo Go) start() returns false and work runs only while the app is open.
 */
export class NativeWorkPort implements WorkPort {
  private askedPermission = false;

  constructor(private readonly channelName: () => string) {}

  start(n: WorkNoticeState): boolean {
    const m = rnyomiNative();
    if (!m) return false;
    this.askNotifications();
    m.setWorkChannelName(this.channelName());
    return m.startWork(n);
  }

  update(n: WorkNoticeState): void {
    rnyomiNative()?.updateWork(n);
  }

  stop(): void {
    rnyomiNative()?.stopWork();
  }

  onAction(fn: (id: string) => void): () => void {
    const sub = rnyomiNative()?.addListener('onWorkAction', (e) => fn(e.id));
    return () => sub?.remove();
  }

  /** Android 13+: the progress notification needs POST_NOTIFICATIONS. Asked once per run. */
  private askNotifications(): void {
    if (this.askedPermission || Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
    this.askedPermission = true;
    void PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => undefined);
  }
}

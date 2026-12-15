import { AppRegistry } from 'react-native';

import { initI18n } from '../i18n';
import { boot, scheduledRefresh } from './bootstrap';

/**
 * The native work service runs this task while downloads or a library refresh
 * are pending (DL-02, LIB-09). It may start with no UI (process restarted by
 * the OS), so it boots the services itself; the task ends when the work does.
 */
export function registerBackgroundTask(): void {
  AppRegistry.registerHeadlessTask('RnyomiWork', () => async () => {
    const r = boot();
    if (r.status !== 'ready') return;
    initI18n(r.services.settings.get('app.language'));
    await r.services.work?.untilIdle();
  });
}

/**
 * LIB-11: the periodic job runs this task. It refreshes the library, notifies
 * about new chapters, and stays while auto-downloads it queued are running.
 */
export function registerScheduledRefreshTask(): void {
  AppRegistry.registerHeadlessTask('RnyomiScheduledRefresh', () => async () => {
    const r = boot();
    if (r.status !== 'ready') return;
    initI18n(r.services.settings.get('app.language'));
    await scheduledRefresh(r.services);
    await r.services.work?.untilIdle();
  });
}

import * as FileSystem from 'expo-file-system/legacy';
import { startActivityAsync } from 'expo-intent-launcher';

import type { ApkInstaller } from '../../domain/updates/updates';

const APK_MIME = 'application/vnd.android.package-archive';
/** Intent.FLAG_GRANT_READ_URI_PERMISSION: lets the installer read the content:// URI. */
const GRANT_READ = 1;

const dir = () => `${FileSystem.cacheDirectory ?? ''}updates/`;

/**
 * SET-06 on Android: downloads the APK into the app's cache, then opens the
 * system package installer with a content:// URI from expo-file-system's
 * FileProvider. Android asks the user to allow "install unknown apps" for
 * rnyomi the first time (REQUEST_INSTALL_PACKAGES).
 */
export const expoApkInstaller: ApkInstaller = {
  async download(url, version, onProgress) {
    await FileSystem.deleteAsync(dir(), { idempotent: true });
    await FileSystem.makeDirectoryAsync(dir(), { intermediates: true });
    const target = `${dir()}rnyomi-${version.replace(/[^0-9A-Za-z.-]/g, '_')}.apk`;
    const task = FileSystem.createDownloadResumable(url, target, {}, (p) => {
      if (p.totalBytesExpectedToWrite > 0) onProgress(p.totalBytesWritten / p.totalBytesExpectedToWrite);
    });
    const res = await task.downloadAsync();
    if (!res || res.status < 200 || res.status >= 300) {
      await FileSystem.deleteAsync(target, { idempotent: true });
      throw new Error(`HTTP ${res?.status ?? '?'}`);
    }
    onProgress(1);
    return res.uri;
  },

  async install(file) {
    const data = await FileSystem.getContentUriAsync(file);
    await startActivityAsync('android.intent.action.VIEW', { data, type: APK_MIME, flags: GRANT_READ });
  },

  async cleanup() {
    await FileSystem.deleteAsync(dir(), { idempotent: true });
  },
};

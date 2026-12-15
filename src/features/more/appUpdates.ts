import type { TFunction } from 'i18next';
import { Alert, Linking } from 'react-native';

import { UpdateCheckError, type Release, type UpdaterState } from '../../domain/updates/updates';

const MAX_NOTES = 700;

/** Shortens release notes for a dialog and drops markdown heading marks. */
export function notesPreview(notes: string): string {
  const plain = notes.replace(/\r\n/g, '\n').replace(/^#+\s*/gm, '').trim();
  return plain.length > MAX_NOTES ? `${plain.slice(0, MAX_NOTES).trimEnd()}…` : plain;
}

/**
 * Offers a newer release: Later, or Install. `install` downloads it and opens the
 * system installer (SET-06); without one it opens the APK, or the release page, in the browser.
 */
export function offerUpdate(t: TFunction, release: Release, current: string, install?: () => void): void {
  const notes = notesPreview(release.notes);
  Alert.alert(
    t('update.available', { version: release.version }),
    [t('update.installed', { version: current }), notes].filter(Boolean).join('\n\n'),
    [
      { text: t('update.later'), style: 'cancel' },
      { text: install ? t('update.install') : t('update.download'), onPress: install ?? (() => void Linking.openURL(release.apkUrl ?? release.url)) },
    ],
  );
}

export function updateErrorText(t: TFunction, e: unknown): string {
  if (e instanceof UpdateCheckError) return t(`update.error.${e.reason}`);
  return t('update.error.network');
}

export function updaterText(t: TFunction, s: UpdaterState): string | null {
  switch (s.kind) {
    case 'downloading':
      return t('update.downloading', { version: s.version, percent: Math.round(s.progress * 100) });
    case 'ready':
      return t('update.readyToInstall', { version: s.version });
    case 'failed':
      return t('update.installFailed', { version: s.version });
    default:
      return null;
  }
}

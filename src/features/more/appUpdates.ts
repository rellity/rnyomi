import type { TFunction } from 'i18next';
import { Alert, Linking } from 'react-native';

import { UpdateCheckError, type Release } from '../../domain/updates/updates';

const MAX_NOTES = 700;

/** Shortens release notes for a dialog and drops markdown heading marks. */
export function notesPreview(notes: string): string {
  const plain = notes.replace(/\r\n/g, '\n').replace(/^#+\s*/gm, '').trim();
  return plain.length > MAX_NOTES ? `${plain.slice(0, MAX_NOTES).trimEnd()}…` : plain;
}

/** Offers a newer release: Later, or download the APK (the release page when it has none). */
export function offerUpdate(t: TFunction, release: Release, current: string): void {
  const notes = notesPreview(release.notes);
  Alert.alert(
    t('update.available', { version: release.version }),
    [t('update.installed', { version: current }), notes].filter(Boolean).join('\n\n'),
    [
      { text: t('update.later'), style: 'cancel' },
      { text: t('update.download'), onPress: () => void Linking.openURL(release.apkUrl ?? release.url) },
    ],
  );
}

export function updateErrorText(t: TFunction, e: unknown): string {
  if (e instanceof UpdateCheckError) return t(`update.error.${e.reason}`);
  return t('update.error.network');
}

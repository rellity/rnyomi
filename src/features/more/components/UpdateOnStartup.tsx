import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { useServices } from '../../shared/services';
import { offerUpdate } from '../appUpdates';

/**
 * With `app.checkUpdates` on, looks for a newer release once per launch and
 * offers it (SET-05). Off by default: nothing is requested unless enabled (NFR-20).
 */
export function UpdateOnStartup() {
  const { settings, updates, updater } = useServices();
  const { t } = useTranslation();
  useEffect(() => {
    if (!updates || !settings.get('app.checkUpdates')) return;
    let live = true;
    updates.check().then(
      (r) => {
        if (live && r.kind === 'update') offerUpdate(t, r.release, r.current, updater ? () => void updater.install(r.release) : undefined);
      },
      () => undefined, // a failed background check stays quiet; About → Check for updates shows errors
    );
    return () => {
      live = false;
    };
    // Once per launch: the language can change later without re-checking.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, updates, updater]);
  return null;
}

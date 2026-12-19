import { useCallback, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Linking } from 'react-native';

import type { AppUpdater, UpdateCheck, UpdaterState } from '../../../domain/updates/updates';
import { ListRow, Screen, SwitchRow } from '../../../ui/components';
import { useServices, useSetting } from '../../shared/services';
import { offerUpdate, updateErrorText, updaterText } from '../appUpdates';

/** Version of docs/spec this build targets. Bump when the implementation catches up with the spec. */
export const SPEC_VERSION = 'v1 (post-M5)';

const RELEASES_URL = 'https://github.com/rellity/rnyomi/releases';

type CheckState = { kind: 'idle' } | { kind: 'checking' } | { kind: 'done'; result: UpdateCheck } | { kind: 'failed'; message: string };

export function AboutScreen() {
  const { t } = useTranslation();
  const { updates, updater } = useServices();
  const [auto, setAuto] = useSetting('app.checkUpdates');
  const [state, setState] = useState<CheckState>({ kind: 'idle' });
  const installing = useUpdaterState(updater);
  const release = state.kind === 'done' && state.result.kind === 'update' ? state.result.release : null;

  const install = release && updater ? () => void updater.install(release) : undefined;

  const check = async () => {
    if (!updates || state.kind === 'checking') return;
    setState({ kind: 'checking' });
    try {
      const result = await updates.check();
      setState({ kind: 'done', result });
      if (result.kind === 'update') offerUpdate(t, result.release, result.current, updater ? () => void updater.install(result.release) : undefined);
    } catch (e) {
      setState({ kind: 'failed', message: updateErrorText(t, e) });
    }
  };

  const onPress = () => {
    if (installing.kind === 'downloading') return;
    // A found release that is downloaded, or failed to download: install (again) instead of re-checking.
    if (install && (installing.kind === 'ready' || installing.kind === 'failed')) install();
    else void check();
  };

  const subtitle =
    updaterText(t, installing) ??
    (state.kind === 'checking'
      ? t('update.checking')
      : state.kind === 'failed'
        ? state.message
        : state.kind === 'done'
          ? state.result.kind === 'update'
            ? t('update.available', { version: state.result.release.version })
            : t('update.upToDate')
          : t('update.tapToCheck'));

  return (
    <Screen scroll>
      <ListRow title={t('about.version')} subtitle={updates?.current ?? '—'} />
      {updates ? (
        <ListRow
          testID="about-check-updates"
          title={t('update.check')}
          subtitle={subtitle}
          onPress={onPress}
          trailing={state.kind === 'checking' || installing.kind === 'downloading' ? <ActivityIndicator /> : undefined}
        />
      ) : null}
      <SwitchRow
        testID="about-auto-updates"
        title={t('setting.app.checkUpdates')}
        subtitle={t('update.autoSummary')}
        value={auto}
        onValueChange={setAuto}
      />
      <ListRow title={t('update.releases')} subtitle={RELEASES_URL.replace('https://', '')} onPress={() => void Linking.openURL(RELEASES_URL)} />
      <ListRow title={t('about.spec')} subtitle={SPEC_VERSION} />
      <ListRow title={t('about.licence')} subtitle={t('about.licence.value')} />
    </Screen>
  );
}

const IDLE: UpdaterState = { kind: 'idle' };
const noSubscribe = () => () => undefined;

function useUpdaterState(updater: AppUpdater | undefined): UpdaterState {
  const subscribe = useCallback((cb: () => void) => (updater ? updater.subscribe(cb) : noSubscribe()), [updater]);
  return useSyncExternalStore(subscribe, () => (updater ? updater.getState() : IDLE));
}

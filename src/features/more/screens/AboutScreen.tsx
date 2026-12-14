import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Linking } from 'react-native';

import type { UpdateCheck } from '../../../domain/updates/updates';
import { ListRow, Screen, SwitchRow } from '../../../ui/components';
import { useServices, useSetting } from '../../shared/services';
import { offerUpdate, updateErrorText } from '../appUpdates';

/** Version of docs/spec this build targets. Bump when the implementation catches up with the spec. */
export const SPEC_VERSION = 'v1 (post-M5)';

const RELEASES_URL = 'https://github.com/rellity/rnyomi/releases';

type CheckState = { kind: 'idle' } | { kind: 'checking' } | { kind: 'done'; result: UpdateCheck } | { kind: 'failed'; message: string };

export function AboutScreen() {
  const { t } = useTranslation();
  const { updates } = useServices();
  const [auto, setAuto] = useSetting('app.checkUpdates');
  const [state, setState] = useState<CheckState>({ kind: 'idle' });

  const check = async () => {
    if (!updates || state.kind === 'checking') return;
    setState({ kind: 'checking' });
    try {
      const result = await updates.check();
      setState({ kind: 'done', result });
      if (result.kind === 'update') offerUpdate(t, result.release, result.current);
    } catch (e) {
      setState({ kind: 'failed', message: updateErrorText(t, e) });
    }
  };

  const subtitle =
    state.kind === 'checking'
      ? t('update.checking')
      : state.kind === 'failed'
        ? state.message
        : state.kind === 'done'
          ? state.result.kind === 'update'
            ? t('update.available', { version: state.result.release.version })
            : t('update.upToDate')
          : t('update.tapToCheck');

  return (
    <Screen scroll>
      <ListRow title={t('about.version')} subtitle={updates?.current ?? '—'} />
      {updates ? (
        <ListRow
          testID="about-check-updates"
          title={t('update.check')}
          subtitle={subtitle}
          onPress={() => void check()}
          trailing={state.kind === 'checking' ? <ActivityIndicator /> : undefined}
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
      <ListRow title={t('about.licence')} subtitle={t('about.licence.tbd')} />
    </Screen>
  );
}

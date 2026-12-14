import Constants from 'expo-constants';
import { useTranslation } from 'react-i18next';

import { ListRow, Screen } from '../../../ui/components';

/** Version of docs/spec this build targets. Bump when the implementation catches up with the spec. */
export const SPEC_VERSION = 'v1 (post-M5)';

export function AboutScreen() {
  const { t } = useTranslation();
  return (
    <Screen scroll>
      <ListRow title={t('about.version')} subtitle={Constants.expoConfig?.version ?? '—'} />
      <ListRow title={t('about.spec')} subtitle={SPEC_VERSION} />
      <ListRow title={t('about.licence')} subtitle={t('about.licence.tbd')} />
    </Screen>
  );
}

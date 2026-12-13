import { useTranslation } from 'react-i18next';

import { EmptyState, Screen } from '../../../ui/components';

/** M0 shell: no plugins can be installed yet (M1). */
export function BrowseScreen() {
  const { t } = useTranslation();
  return (
    <Screen>
      <EmptyState
        title={t('browse.empty.title')}
        message={t('browse.empty.message')}
        action={{ label: t('browse.empty.action'), onPress: () => {}, disabled: true }}
      />
    </Screen>
  );
}

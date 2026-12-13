import { useTranslation } from 'react-i18next';

import { EmptyState, Screen } from '../../../ui/components';

/** Placeholder route so navigation and deep links can target it. Real reader in M3. */
export function ReaderScreen() {
  const { t } = useTranslation();
  return (
    <Screen>
      <EmptyState title={t('reader.title')} message={t('reader.placeholder')} />
    </Screen>
  );
}

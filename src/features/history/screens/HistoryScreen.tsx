import { useTranslation } from 'react-i18next';

import { EmptyState, Screen } from '../../../ui/components';
import { useSetting } from '../../shared/services';

/** M0 shell: always empty (HIS-* arrive in M3). Shows the incognito hint from the spec. */
export function HistoryScreen() {
  const { t } = useTranslation();
  const [incognito] = useSetting('reader.incognito');
  return (
    <Screen>
      <EmptyState
        title={t('history.empty.title')}
        message={incognito ? t('history.empty.incognito') : undefined}
      />
    </Screen>
  );
}

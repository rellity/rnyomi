import { useTranslation } from 'react-i18next';

import { EmptyState, Screen } from '../../../ui/components';
import type { TabScreenProps } from '../../shared/navigation';

/** M0 shell: always the "empty library" state. The real grid arrives in M2. */
export function LibraryScreen({ navigation }: TabScreenProps<'Library'>) {
  const { t } = useTranslation();
  return (
    <Screen>
      <EmptyState
        title={t('library.empty.title')}
        message={t('library.empty.message')}
        action={{ label: t('library.empty.action'), onPress: () => navigation.navigate('Browse') }}
      />
    </Screen>
  );
}

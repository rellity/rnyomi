import { useTranslation } from 'react-i18next';

import { ListRow, Screen, SwitchRow } from '../../../ui/components';
import type { TabScreenProps } from '../../shared/navigation';
import { useSetting } from '../../shared/services';

export function MoreScreen({ navigation }: TabScreenProps<'More'>) {
  const { t } = useTranslation();
  const [incognito, setIncognito] = useSetting('reader.incognito');
  return (
    <Screen scroll>
      <SwitchRow
        title={t('more.incognito')}
        subtitle={t('more.incognito.summary')}
        value={incognito}
        onValueChange={setIncognito}
        testID="more-incognito"
      />
      <ListRow title={t('more.downloadQueue')} subtitle={t('more.downloadQueue.soon')} disabled />
      <ListRow title={t('more.settings')} onPress={() => navigation.navigate('Settings')} />
      <ListRow title={t('more.about')} onPress={() => navigation.navigate('About')} />
    </Screen>
  );
}

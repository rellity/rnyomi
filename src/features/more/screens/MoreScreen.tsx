import { useTranslation } from 'react-i18next';

import { ListRow, Screen, SwitchRow } from '../../../ui/components';
import type { TabScreenProps } from '../../shared/navigation';
import { useMemo } from 'react';

import { useServices, useSetting, useStoreVersion } from '../../shared/services';

export function MoreScreen({ navigation }: TabScreenProps<'More'>) {
  const { t } = useTranslation();
  const [incognito, setIncognito] = useSetting('reader.incognito');
  const { downloadQueue } = useServices();
  const version = useStoreVersion(downloadQueue);
  const queued = useMemo(() => {
    void version;
    return downloadQueue.queue().length;
  }, [downloadQueue, version]);
  return (
    <Screen scroll>
      <SwitchRow
        title={t('more.incognito')}
        subtitle={t('more.incognito.summary')}
        value={incognito}
        onValueChange={setIncognito}
        testID="more-incognito"
      />
      <ListRow
        testID="more-queue"
        title={t('more.downloadQueue')}
        subtitle={queued ? t('more.downloadQueue.summary', { count: queued }) : undefined}
        onPress={() => navigation.navigate('DownloadQueue')}
      />
      <ListRow title={t('more.settings')} onPress={() => navigation.navigate('Settings')} />
      <ListRow title={t('more.about')} onPress={() => navigation.navigate('About')} />
    </Screen>
  );
}

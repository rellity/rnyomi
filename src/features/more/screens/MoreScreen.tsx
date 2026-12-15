import { useTranslation } from 'react-i18next';
import { Image, View } from 'react-native';

import { ListRow, Screen, SwitchRow, Text } from '../../../ui/components';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { spacing } from '../../../ui/theme/tokens';
import type { TabScreenProps } from '../../shared/navigation';
import { useMemo } from 'react';

import { useServices, useSetting, useStoreVersion } from '../../shared/services';

export function MoreScreen({ navigation }: TabScreenProps<'More'>) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [incognito, setIncognito] = useSetting('reader.incognito');
  const { downloadQueue } = useServices();
  const version = useStoreVersion(downloadQueue);
  const queued = useMemo(() => {
    void version;
    return downloadQueue.queue().length;
  }, [downloadQueue, version]);
  return (
    <Screen scroll>
      <View style={{ alignItems: 'center', paddingVertical: spacing.xl, gap: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Image accessibilityIgnoresInvertColors source={require('../../../../assets/icon.png')} style={{ width: 72, height: 72, borderRadius: 36 }} />
        <Text variant="heading">{t('app.name')}</Text>
      </View>
      <SwitchRow
        leading={incognito ? 'incognito' : 'incognito-off'}
        title={t('more.incognito')}
        subtitle={t('more.incognito.summary')}
        value={incognito}
        onValueChange={setIncognito}
        testID="more-incognito"
      />
      <ListRow
        testID="more-queue"
        leading="download-outline"
        title={t('more.downloadQueue')}
        subtitle={queued ? t('more.downloadQueue.summary', { count: queued }) : undefined}
        onPress={() => navigation.navigate('DownloadQueue')}
      />
      <ListRow testID="more-categories" leading="label-multiple-outline" title={t('categories.title')} onPress={() => navigation.navigate('Categories')} />
      <ListRow leading="cog-outline" title={t('more.settings')} onPress={() => navigation.navigate('Settings')} />
      <ListRow leading="information-outline" title={t('more.about')} onPress={() => navigation.navigate('About')} />
    </Screen>
  );
}

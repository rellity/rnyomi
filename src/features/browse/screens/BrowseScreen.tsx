import { useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Screen, Segmented, TextButton } from '../../../ui/components';
import type { TabScreenProps } from '../../shared/navigation';
import { PluginsTab } from '../components/PluginsTab';
import { SourcesTab } from '../components/SourcesTab';
import { updateCount } from '../pluginSections';
import { usePluginCatalog } from '../usePlugins';

type Tab = 'sources' | 'plugins';

export function BrowseScreen({ navigation }: TabScreenProps<'Browse'>) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<Tab>('sources');
  const updates = updateCount(usePluginCatalog());

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () =>
        tab === 'plugins' ? (
          <TextButton label={t('repos.title')} onPress={() => navigation.navigate('Repos')} />
        ) : (
          <View style={{ flexDirection: 'row' }}>
            <TextButton testID="open-link" label={t('openLink.short')} onPress={() => navigation.navigate('OpenLink', {})} />
            <TextButton testID="global-search-open" label={t('globalSearch.short')} onPress={() => navigation.navigate('GlobalSearch', {})} />
          </View>
        ),
    });
  }, [navigation, tab, t]);

  return (
    <Screen>
      <Segmented<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'sources', label: t('browse.sources') },
          { value: 'plugins', label: t('browse.plugins'), badge: updates },
        ]}
      />
      {tab === 'sources' ? <SourcesTab onGoToPlugins={() => setTab('plugins')} /> : <PluginsTab />}
    </Screen>
  );
}

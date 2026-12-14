import { useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { HeaderActions, IconButton, Screen, Segmented } from '../../../ui/components';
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
          <IconButton icon="source-repository" label={t('repos.title')} onPress={() => navigation.navigate('Repos')} />
        ) : (
          <HeaderActions>
            <IconButton testID="open-link" icon="link-variant" label={t('openLink.short')} onPress={() => navigation.navigate('OpenLink', {})} />
            <IconButton testID="global-search-open" icon="magnify" label={t('globalSearch.short')} onPress={() => navigation.navigate('GlobalSearch', {})} />
          </HeaderActions>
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

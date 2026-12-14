import { useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, FlatList } from 'react-native';

import { EmptyState, IconButton, ListRow, Screen, TextButton } from '../../../ui/components';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices } from '../../shared/services';
import { usePluginCatalog } from '../usePlugins';

/** Repo list (browse.md). Removing a repo keeps its installed plugins. */
export function ReposScreen({ navigation }: RootScreenProps<'Repos'>) {
  const { t } = useTranslation();
  const { plugins } = useServices();
  const { repos, repoErrors } = usePluginCatalog();

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => <IconButton icon="plus" label={t('repos.add')} onPress={() => navigation.navigate('AddRepo', {})} />,
    });
  }, [navigation, t]);

  const confirmRemove = (id: number, name: string) =>
    Alert.alert(t('repos.removeTitle', { name }), t('repos.removeMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('repos.remove'), style: 'destructive', onPress: () => plugins.removeRepo(id) },
    ]);

  return (
    <Screen>
      <FlatList
        data={repos}
        keyExtractor={(r) => String(r.id)}
        ListEmptyComponent={
          <EmptyState
            icon="source-repository"
            title={t('plugins.noRepos.title')}
            message={t('plugins.noRepos.message')}
            action={{ label: t('repos.add'), onPress: () => navigation.navigate('AddRepo', {}) }}
          />
        }
        contentContainerStyle={repos.length === 0 ? { flexGrow: 1 } : undefined}
        renderItem={({ item }) => {
          const err = repoErrors[item.id] ?? item.lastError;
          const status = err
            ? t('repos.error', { reason: err })
            : item.lastFetchedAt
              ? t('repos.fetched', { date: new Date(item.lastFetchedAt).toLocaleString() })
              : '';
          return (
            <ListRow
              testID={`repo-${item.id}`}
              title={item.name || item.url}
              subtitle={[item.url, status].filter(Boolean).join('\n')}
              trailing={<TextButton label={t('repos.remove')} onPress={() => confirmRemove(item.id, item.name || item.url)} />}
            />
          );
        }}
      />
    </Screen>
  );
}

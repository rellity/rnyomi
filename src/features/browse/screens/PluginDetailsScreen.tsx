import { useLayoutEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';

import { Button, EmptyState, ListRow, Screen, SectionHeader, SwitchRow, Text, TextButton } from '../../../ui/components';
import { spacing } from '../../../ui/theme/tokens';
import { describeError } from '../../shared/errors';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices } from '../../shared/services';
import { usePluginCatalog } from '../usePlugins';

export function PluginDetailsScreen({ route, navigation }: RootScreenProps<'PluginDetails'>) {
  const { t } = useTranslation();
  const { plugins } = useServices();
  const catalog = usePluginCatalog();
  const [showLogs, setShowLogs] = useState(false);
  const row = catalog.rows.find((r) => r.kind === 'installed' && r.plugin.id === route.params.pluginId);
  const plugin = row?.kind === 'installed' ? row.plugin : null;

  useLayoutEffect(() => {
    navigation.setOptions({ title: plugin?.name ?? t('pluginDetails.title') });
  }, [navigation, plugin?.name, t]);

  if (!plugin || row?.kind !== 'installed') {
    return (
      <Screen>
        <EmptyState title={t('pluginDetails.gone')} />
      </Screen>
    );
  }

  const uninstall = () =>
    Alert.alert(t('pluginDetails.uninstallTitle', { name: plugin.name }), t('pluginDetails.uninstallMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('pluginDetails.uninstall'),
        style: 'destructive',
        onPress: () =>
          plugins
            .uninstall(plugin.id)
            .then(() => navigation.goBack())
            .catch((e: unknown) => Alert.alert(t('plugins.failed', { name: plugin.name }), describeError(t, e).message)),
      },
    ]);

  const logs = showLogs ? plugins.getLogs(plugin.id) : [];

  return (
    <Screen scroll>
      <ListRow title={t('pluginDetails.version')} subtitle={plugin.version} />
      <ListRow title={t('pluginDetails.id')} subtitle={plugin.id} />
      <ListRow title={t('pluginDetails.repo')} subtitle={row.repoName ?? t('plugins.repoRemoved')} />
      {plugin.status !== 'ok' ? <ListRow title={t('pluginDetails.status')} subtitle={t(`plugins.status.${plugin.status}`)} /> : null}
      <SwitchRow testID="plugin-enabled" title={t('pluginDetails.enabled')} value={plugin.enabled} onValueChange={(v) => plugins.setEnabled(plugin.id, v)} />

      <SectionHeader title={t('pluginDetails.sources')} />
      {plugin.sourceIds.map((sid) => (
        <ListRow
          key={sid}
          title={sid.slice(plugin.id.length + 1)}
          trailing={
            <TextButton
              label={t('pluginDetails.settings')}
              onPress={() => navigation.navigate('SourceSettings', { sourceId: sid, title: plugin.name })}
            />
          }
        />
      ))}

      <SectionHeader title={t('pluginDetails.logs')} />
      {!showLogs ? (
        <ListRow title={t('pluginDetails.showLogs')} onPress={() => setShowLogs(true)} />
      ) : logs.length === 0 ? (
        <ListRow title={t('pluginDetails.noLogs')} />
      ) : (
        <View style={{ paddingHorizontal: spacing.lg, gap: spacing.xs }}>
          {logs.map((l, i) => (
            <Text key={i} variant="caption" selectable>
              {`${new Date(l.at).toLocaleTimeString()} ${l.level.toUpperCase()} ${l.message}`}
            </Text>
          ))}
        </View>
      )}

      <View style={{ padding: spacing.lg }}>
        <Button kind="danger" label={t('pluginDetails.uninstall')} onPress={uninstall} />
      </View>
    </Screen>
  );
}

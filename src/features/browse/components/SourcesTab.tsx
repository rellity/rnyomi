import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { SectionList } from 'react-native';

import { EmptyState, ListRow, SectionHeader } from '../../../ui/components';
import { usePluginCatalog } from '../usePlugins';

/**
 * Sources from enabled, compatible plugins (BRW-01). The catalogue screens,
 * pinning and recently used arrive in M2.
 */
export function SourcesTab({ onGoToPlugins }: { onGoToPlugins: () => void }) {
  const { t } = useTranslation();
  const catalog = usePluginCatalog();
  const sections = useMemo(() => {
    const byPlugin = catalog.rows
      .filter((r) => r.kind === 'installed' && r.plugin.enabled && r.plugin.status === 'ok')
      .map((r) => (r.kind === 'installed' ? r.plugin : null)!)
      .filter((p) => p.sourceIds.length > 0);
    return byPlugin.length ? [{ title: t('sources.all'), data: byPlugin }] : [];
  }, [catalog, t]);

  if (sections.length === 0) {
    return (
      <EmptyState
        title={t('browse.empty.title')}
        message={t('browse.empty.message')}
        action={{ label: t('browse.empty.action'), onPress: onGoToPlugins }}
      />
    );
  }
  return (
    <SectionList
      sections={sections}
      keyExtractor={(p) => p.id}
      renderSectionHeader={({ section }) => <SectionHeader title={section.title} />}
      renderItem={({ item }) => <ListRow title={item.name} subtitle={item.lang} />}
      stickySectionHeadersEnabled={false}
    />
  );
}

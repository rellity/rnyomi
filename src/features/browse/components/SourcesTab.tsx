import { useNavigation } from '@react-navigation/native';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, SectionList } from 'react-native';

import type { SourceEntry } from '../../../domain/sources/SourceGateway';
import { deviceLocale } from '../../../i18n';
import { EmptyState, ListRow, SectionHeader, Tag, TextButton } from '../../../ui/components';
import { SourceIcon } from '../../../ui/components/media';
import { languageName } from '../../shared/languages';
import { useServices } from '../../shared/services';
import { useVisibleSources } from '../useSources';

/** Sources tab (browse.md): Pinned, Recently used (5), then All by language. */
export function SourcesTab({ onGoToPlugins }: { onGoToPlugins: () => void }) {
  const { t, i18n } = useTranslation();
  const navigation = useNavigation();
  const { sources } = useServices();
  const device = deviceLocale().split('-')[0] ?? 'en';
  const visible = useVisibleSources(deviceLocale());

  const sections = useMemo(() => {
    const out: { key: string; title: string; data: SourceEntry[] }[] = [];
    const pinned = visible.filter((s) => s.pinned);
    if (pinned.length) out.push({ key: 'pinned', title: t('sources.pinned'), data: pinned });
    const recent = visible.filter((s) => s.lastUsedAt > 0 && !s.pinned).sort((a, b) => b.lastUsedAt - a.lastUsedAt).slice(0, 5);
    if (recent.length) out.push({ key: 'recent', title: t('sources.recent'), data: recent });
    const byLang = new Map<string, SourceEntry[]>();
    for (const s of visible) byLang.set(s.lang, [...(byLang.get(s.lang) ?? []), s]);
    const rank = (l: string) => (l.split('-')[0] === device ? 0 : l === 'multi' ? 1 : 2);
    for (const [lang, list] of [...byLang].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))) {
      out.push({ key: `lang-${lang}`, title: lang === 'local' ? t('sources.local') : languageName(lang, i18n.language), data: list });
    }
    return out;
  }, [visible, device, t, i18n.language]);

  if (visible.length === 0) {
    return (
      <EmptyState icon="puzzle-outline" title={t('browse.empty.title')} message={t('browse.empty.message')} action={{ label: t('browse.empty.action'), onPress: onGoToPlugins }} />
    );
  }

  const menu = (s: SourceEntry) =>
    Alert.alert(s.name, undefined, [
      { text: s.pinned ? t('sources.unpin') : t('sources.pin'), onPress: () => sources.setPinned(s.id, !s.pinned) },
      ...(s.pluginId ? [{ text: t('sources.settings'), onPress: () => navigation.navigate('SourceSettings', { sourceId: s.id, title: s.name }) }] : []),
      { text: t('common.cancel'), style: 'cancel' as const },
    ]);

  return (
    <SectionList
      sections={sections}
      keyExtractor={(s, i) => `${s.id}-${i}`}
      renderSectionHeader={({ section }) => <SectionHeader title={section.title} />}
      renderItem={({ item }) => (
        <ListRow
          testID={`source-${item.id}`}
          title={item.name}
          subtitle={item.lang === 'local' ? undefined : languageName(item.lang, i18n.language)}
          leading={<SourceIcon uri={item.iconUrl} name={item.name} />}
          onPress={() => navigation.navigate('Catalogue', { sourceId: item.id })}
          onLongPress={() => menu(item)}
          trailing={
            <>
              {item.nsfw ? <Tag label={t('plugins.nsfw')} tone="danger" /> : null}
              {item.supportsLatest ? (
                <TextButton label={t('catalogue.latest')} onPress={() => navigation.navigate('Catalogue', { sourceId: item.id, mode: 'latest' })} />
              ) : null}
            </>
          }
        />
      )}
      stickySectionHeadersEnabled={false}
    />
  );
}

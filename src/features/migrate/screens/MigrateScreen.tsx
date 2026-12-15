import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, ScrollView, View } from 'react-native';

import { runGlobalSearch, type SourceSearchState } from '../../../domain/sources/globalSearch';
import type { MangaRef } from '../../../domain/sources/types';
import { deviceLocale } from '../../../i18n';
import { Button, EmptyState, ListRow, Screen, SwitchRow, Text } from '../../../ui/components';
import { SearchBar, Sheet } from '../../../ui/components/media';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { radius, spacing } from '../../../ui/theme/tokens';
import { useVisibleSources } from '../../browse/useSources';
import { SourceCoverCard, SourceCoverImage } from '../../shared/covers';
import { describeError } from '../../shared/errors';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices } from '../../shared/services';

interface Pick {
  sourceId: string;
  sourceName: string;
  ref: MangaRef;
}

/**
 * LIB-13: moves a series to another source. Searches the other sources for its
 * title; picking a result asks what to carry over, then migrates or copies.
 */
export function MigrateScreen({ route, navigation }: RootScreenProps<'Migrate'>) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { sources, library, series } = useServices();
  const from = useMemo(() => library.getSeries(route.params.mangaId), [library, route.params.mangaId]);
  const visible = useVisibleSources(deviceLocale());
  const targets = useMemo(() => visible.filter((s) => s.id !== 'local' && s.id !== from?.sourceId && s.available), [visible, from?.sourceId]);
  const [query, setQuery] = useState(from?.title ?? '');
  const [submitted, setSubmitted] = useState(from?.title ?? '');
  const [results, setResults] = useState<Record<string, SourceSearchState>>({});
  const [pick, setPick] = useState<Pick | null>(null);
  const [chapters, setChapters] = useState(true);
  const [settings, setSettings] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    navigation.setOptions({ title: t('migrate.title') });
  }, [navigation, t]);

  useEffect(() => {
    if (!submitted) return;
    const ac = new AbortController();
    void runGlobalSearch(sources, targets, submitted, ac.signal, (id, st) => {
      if (!ac.signal.aborted) setResults((r) => ({ ...r, [id]: st }));
    });
    return () => ac.abort();
  }, [sources, targets, submitted]);

  if (!from) return <EmptyState icon="alert-circle-outline" title={t('migrate.missing')} />;
  const fromSource = sources.info(from.sourceId)?.name ?? from.sourceId;

  const run = async (replace: boolean) => {
    if (!pick) return;
    setBusy(true);
    setError(null);
    try {
      const toId = await series.migrate(from.id, { sourceId: pick.sourceId, ref: pick.ref }, { replace, chapters, settings });
      setPick(null);
      navigation.replace('SeriesDetails', { mangaId: toId, fromLibrary: true });
    } catch (e) {
      setError(describeError(t, e, pick.sourceName).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md }}>
        {from.coverUrl ? (
          <SourceCoverImage sourceId={from.sourceId} url={from.coverUrl} style={{ width: 40, height: 56, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised }} />
        ) : null}
        <View style={{ flex: 1 }}>
          <Text numberOfLines={2}>{from.title}</Text>
          <Text variant="caption" muted>
            {t('migrate.from', { source: fromSource })}
          </Text>
        </View>
      </View>
      <SearchBar
        testID="migrate-search"
        value={query}
        onChangeText={setQuery}
        onSubmit={() => {
          setResults({});
          setSubmitted(query.trim());
        }}
        placeholder={t('globalSearch.placeholder')}
      />
      {targets.length === 0 ? (
        <EmptyState icon="puzzle-outline" title={t('migrate.noSources')} />
      ) : (
        <FlatList
          data={targets}
          keyExtractor={(s) => s.id}
          renderItem={({ item: s }) => {
            const st = results[s.id] ?? { status: 'pending' };
            return (
              <View testID={`mig-${s.id}`} style={{ paddingVertical: spacing.sm }}>
                <Text variant="heading" style={{ paddingHorizontal: spacing.lg }}>
                  {s.name}
                </Text>
                {st.status === 'pending' || st.status === 'loading' ? (
                  <ActivityIndicator style={{ margin: spacing.md }} color={colors.primary} />
                ) : st.status === 'error' ? (
                  <Text style={{ color: colors.danger, paddingHorizontal: spacing.lg }}>{t('globalSearch.failed', { code: st.error.code })}</Text>
                ) : st.items.length === 0 ? (
                  <Text muted style={{ paddingHorizontal: spacing.lg }}>
                    {t('catalogue.noResults')}
                  </Text>
                ) : (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.sm }}>
                    {st.items.map((m) => (
                      <SourceCoverCard
                        key={m.url}
                        testID={`mig-pick-${s.id}-${m.url}`}
                        sourceId={s.id}
                        width={120}
                        title={m.title}
                        coverUrl={m.coverUrl ?? null}
                        onPress={() => {
                          setError(null);
                          setPick({ sourceId: s.id, sourceName: s.name, ref: m });
                        }}
                      />
                    ))}
                  </ScrollView>
                )}
              </View>
            );
          }}
        />
      )}
      <Sheet visible={!!pick} onClose={() => !busy && setPick(null)} title={t('migrate.confirmTitle')}>
        <ListRow title={pick?.ref.title ?? ''} subtitle={t('migrate.to', { source: pick?.sourceName ?? '' })} />
        <SwitchRow testID="mig-chapters" title={t('migrate.chapters')} subtitle={t('migrate.chaptersHint')} value={chapters} onValueChange={setChapters} />
        <SwitchRow testID="mig-settings" title={t('migrate.settings')} subtitle={t('migrate.settingsHint')} value={settings} onValueChange={setSettings} />
        {error ? (
          <Text testID="mig-error" style={{ color: colors.danger, paddingHorizontal: spacing.lg, paddingTop: spacing.sm }}>
            {error}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: spacing.sm, padding: spacing.lg }}>
          {busy ? (
            <ActivityIndicator testID="mig-busy" style={{ flex: 1 }} color={colors.primary} />
          ) : (
            <>
              <View style={{ flex: 1 }}>
                <Button testID="mig-copy" kind="secondary" label={t('migrate.copy')} onPress={() => void run(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button testID="mig-move" label={t('migrate.move')} onPress={() => void run(true)} />
              </View>
            </>
          )}
        </View>
        <Text variant="caption" muted style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.lg }}>
          {t('migrate.explain')}
        </Text>
      </Sheet>
    </Screen>
  );
}

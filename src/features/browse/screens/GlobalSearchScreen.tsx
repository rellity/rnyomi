import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, ScrollView, View } from 'react-native';

import { runGlobalSearch, type SourceSearchState } from '../../../domain/sources/globalSearch';
import { deviceLocale } from '../../../i18n';
import { EmptyState, Screen, Text, TextButton } from '../../../ui/components';
import { Chip, ChipRow, SearchBar } from '../../../ui/components/media';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { spacing } from '../../../ui/theme/tokens';
import { SourceCoverCard } from '../../shared/covers';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices, useStoreVersion } from '../../shared/services';
import { useVisibleSources } from '../useSources';

export function GlobalSearchScreen({ route, navigation }: RootScreenProps<'GlobalSearch'>) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { sources, library, series } = useServices();
  const visible = useVisibleSources(deviceLocale());
  const [query, setQuery] = useState(route.params?.query ?? '');
  const [submitted, setSubmitted] = useState(route.params?.query ?? '');
  const [results, setResults] = useState<Record<string, SourceSearchState>>({});
  const [onlyResults, setOnlyResults] = useState(false);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [attempt, setAttempt] = useState<Record<string, number>>({});
  const libVersion = useStoreVersion(library);

  const targets = useMemo(() => visible.filter((s) => s.id !== 'local' && (!pinnedOnly || s.pinned)), [visible, pinnedOnly]);

  // BRW-06: a new query (or leaving the screen) aborts the previous run.
  useEffect(() => {
    if (!submitted) return;
    const ac = new AbortController();
    void runGlobalSearch(sources, targets, submitted, ac.signal, (id, st) => {
      if (!ac.signal.aborted) setResults((r) => ({ ...r, [id]: st }));
    });
    return () => ac.abort();
  }, [sources, targets, submitted]);

  const retry = (id: string) => {
    const s = targets.find((x) => x.id === id);
    if (!s) return;
    setAttempt((a) => ({ ...a, [id]: (a[id] ?? 0) + 1 }));
    const ac = new AbortController();
    void runGlobalSearch(sources, [s], submitted, ac.signal, (sid, st) => setResults((r) => ({ ...r, [sid]: st })));
  };

  const owned = useMemo(() => {
    void libVersion;
    return new Map(targets.map((s) => [s.id, library.libraryUrls(s.id)]));
  }, [targets, library, libVersion]);

  const rows = targets.filter((s) => {
    const st = results[s.id];
    return !onlyResults || (st?.status === 'done' && st.items.length > 0);
  });

  return (
    <Screen>
      <SearchBar testID="global-search" autoFocus value={query} onChangeText={setQuery} onSubmit={() => {
          setResults({});
          setSubmitted(query.trim());
        }} placeholder={t('globalSearch.placeholder')} />
      <ChipRow>
        <Chip label={t('globalSearch.hasResults')} selected={onlyResults} onPress={() => setOnlyResults((v) => !v)} />
        <Chip label={t('globalSearch.pinnedOnly')} selected={pinnedOnly} onPress={() => setPinnedOnly((v) => !v)} />
      </ChipRow>
      {!submitted ? (
        <EmptyState icon="magnify" title={t('globalSearch.prompt')} />
      ) : targets.length === 0 ? (
        <EmptyState icon="puzzle-outline" title={t('browse.empty.title')} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(s) => `${s.id}-${attempt[s.id] ?? 0}`}
          renderItem={({ item: s }) => {
            const st = results[s.id] ?? { status: 'pending' };
            return (
              <View testID={`gs-${s.id}`} style={{ paddingVertical: spacing.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingStart: spacing.lg }}>
                  <Text variant="heading">{s.name}</Text>
                  {st.status === 'done' && st.items.length ? (
                    <TextButton label={t('globalSearch.seeAll')} onPress={() => navigation.navigate('Catalogue', { sourceId: s.id, query: submitted })} />
                  ) : null}
                </View>
                {st.status === 'pending' || st.status === 'loading' ? (
                  <ActivityIndicator style={{ margin: spacing.md }} color={colors.primary} />
                ) : st.status === 'error' ? (
                  <Pressable accessibilityRole="button" onPress={() => retry(s.id)} style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
                    <Text style={{ color: colors.danger }}>{t('globalSearch.failed', { code: st.error.code })}</Text>
                  </Pressable>
                ) : st.items.length === 0 ? (
                  <Text muted style={{ paddingHorizontal: spacing.lg }}>
                    {t('catalogue.noResults')}
                  </Text>
                ) : (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.sm }}>
                    {st.items.map((m) => {
                      const inLib = owned.get(s.id)?.has(m.url) ?? false;
                      return (
                        <SourceCoverCard
                          key={m.url}
                          sourceId={s.id}
                          width={120}
                          title={m.title}
                          coverUrl={m.coverUrl ?? null}
                          dimmed={inLib}
                          badges={inLib ? [{ label: t('catalogue.inLibrary') }] : undefined}
                          onPress={() => navigation.navigate('SeriesDetails', { mangaId: series.open(s.id, m) })}
                        />
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            );
          }}
        />
      )}
    </Screen>
  );
}

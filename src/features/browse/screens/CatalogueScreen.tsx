import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, View } from 'react-native';

import { defaultFilterState, filterValues, isDefaultFilterState, type FilterState } from '../../../domain/sources/filters';
import type { Filter, MangaRef, Source } from '../../../domain/sources/types';
import { EmptyState, IconButton, Screen, Tag } from '../../../ui/components';
import { Chip, ChipRow, SearchBar, Snackbar, type SnackbarMessage } from '../../../ui/components/media';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { spacing } from '../../../ui/theme/tokens';
import { ErrorState } from '../../shared/ErrorState';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices, useStoreVersion } from '../../shared/services';
import { FilterSheet } from '../components/FilterSheet';
import { MangaGrid } from '../components/MangaGrid';
import { usePagedResults } from '../usePagedResults';

type Mode = 'popular' | 'latest' | 'search';

export function CatalogueScreen({ route, navigation }: RootScreenProps<'Catalogue'>) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { sources, library, series, local } = useServices();
  const { sourceId } = route.params;
  const resolved = useMemo((): { source: Source | null; missing: unknown } => {
    try {
      return { source: sources.get(sourceId), missing: null };
    } catch (e) {
      return { source: null, missing: e };
    }
  }, [sources, sourceId]);
  const { source, missing } = resolved;
  const [mode, setMode] = useState<Mode>(route.params.query ? 'search' : (route.params.mode ?? 'popular'));
  const [query, setQuery] = useState(route.params.query ?? '');
  const [submitted, setSubmitted] = useState(route.params.query ?? '');
  const [filters, setFilters] = useState<Filter[]>([]);
  const [draft, setDraft] = useState<FilterState>({});
  const [applied, setApplied] = useState<FilterState>({});
  const [sheet, setSheet] = useState(false);
  const [snack, setSnack] = useState<SnackbarMessage | null>(null);
  const libVersion = useStoreVersion(library);

  useEffect(() => {
    if (!source) return;
    sources.markUsed(source.info.id);
    let live = true;
    source.getFilters().then(
      (f) => {
        if (!live) return;
        setFilters(f);
        setDraft(defaultFilterState(f));
        setApplied(defaultFilterState(f));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [sources, source]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: source?.info.name ?? '',
      headerRight: () =>
        source ? (
          <IconButton
            icon="earth"
            label={t('common.openInWebView')}
            onPress={() => source.info.baseUrl && navigation.navigate('WebView', { url: source.info.baseUrl, title: source.info.name })}
          />
        ) : null,
    });
  }, [navigation, source, t]);

  const key = `${mode}|${submitted}|${JSON.stringify(applied)}|${source ? 1 : 0}`;
  const fetchPage = useCallback(
    (page: number, signal: AbortSignal) => {
      if (!source) return new Promise<never>(() => undefined);
      if (mode === 'latest') return source.getLatest(page, { signal });
      if (mode === 'search') return source.search(submitted, page, filterValues(filters, applied), { signal });
      return source.getPopular(page, { signal });
    },
    [source, mode, submitted, filters, applied],
  );
  const { state, reload, loadMore, retryPage } = usePagedResults(key, fetchPage);
  const owned = useMemo(() => {
    void libVersion;
    return library.libraryUrls(sourceId);
  }, [library, sourceId, libVersion]);

  // BRW-05: query or filters → search mode from page 1; clearing with default filters → Popular.
  const submit = () => {
    if (query.trim() === '' && isDefaultFilterState(filters, applied)) {
      setSubmitted('');
      setMode('popular');
    } else {
      setSubmitted(query.trim());
      setMode('search');
    }
  };
  const onQueryChange = (v: string) => {
    setQuery(v);
    if (v === '' && mode === 'search' && isDefaultFilterState(filters, applied)) {
      setSubmitted('');
      setMode('popular');
    }
  };

  const open = (m: MangaRef) => navigation.navigate('SeriesDetails', { mangaId: series.open(sourceId, m) });
  // BRW-04: long-press toggles library membership with Undo.
  const toggle = (m: MangaRef) => {
    const id = series.open(sourceId, m);
    const wasIn = library.getSeries(id)?.inLibrary ?? false;
    library.setInLibrary([id], !wasIn);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    setSnack({
      text: wasIn ? t('catalogue.removed', { title: m.title }) : t('catalogue.added', { title: m.title }),
      action: { label: t('common.undo'), onPress: () => library.setInLibrary([id], wasIn) },
    });
  };

  if (missing) return <Screen><ErrorState error={missing} /></Screen>;

  const filtersActive = !isDefaultFilterState(filters, applied);
  return (
    <Screen>
      <SearchBar testID="catalogue-search" value={query} onChangeText={onQueryChange} onSubmit={submit} placeholder={t('catalogue.searchPlaceholder')} />
      {source?.info.baseUrl?.startsWith('http://') ? (
        <View testID="insecure" style={{ paddingHorizontal: 12, paddingTop: 4 }}>
          <Tag tone="danger" label={t('catalogue.insecure')} />
        </View>
      ) : null}
      <ChipRow>
        <Chip testID="chip-popular" label={t('catalogue.popular')} selected={mode === 'popular'} onPress={() => { setMode('popular'); setQuery(''); setSubmitted(''); }} />
        {source?.info.supportsLatest ? (
          <Chip testID="chip-latest" label={t('catalogue.latest')} selected={mode === 'latest'} onPress={() => { setMode('latest'); setQuery(''); setSubmitted(''); }} />
        ) : null}
        {filters.length ? <Chip testID="chip-filters" label={t('catalogue.filters')} dot={filtersActive} selected={mode === 'search' && filtersActive} onPress={() => setSheet(true)} /> : null}
      </ChipRow>
      {state.status === 'loading' ? (
        <View testID="catalogue-loading" style={{ flex: 1, justifyContent: 'center' }}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      ) : state.status === 'error' ? (
        <ErrorState error={state.error} sourceName={source?.info.name} onRetry={reload} webUrl={source?.info.baseUrl} />
      ) : state.items.length === 0 && sourceId === 'local' && mode !== 'search' ? (
        <EmptyState
          title={t('local.empty.title')}
          message={t('local.empty.message', { path: local.rootPaths()[0] ?? '' })}
          action={{ label: t('local.copyPath'), onPress: () => void Clipboard.setStringAsync(local.rootPaths()[0] ?? '') }}
        />
      ) : state.items.length === 0 ? (
        <EmptyState icon="text-search" title={t('catalogue.noResults')} />
      ) : (
        <MangaGrid
          sourceId={sourceId}
          items={state.items}
          inLibrary={owned}
          onPress={open}
          onLongPress={toggle}
          onEndReached={loadMore}
          loadingMore={state.loadingMore}
          pageError={state.pageError}
          onRetryPage={retryPage}
        />
      )}
      <FilterSheet
        visible={sheet}
        filters={filters}
        state={draft}
        onChange={(k, v) => setDraft((d) => ({ ...d, [k]: v }))}
        onReset={() => setDraft(defaultFilterState(filters))}
        onClose={() => setSheet(false)}
        onApply={() => {
          setSheet(false);
          setApplied(draft);
          setSubmitted(query.trim());
          setMode('search');
        }}
      />
      <Snackbar message={snack} onHide={() => setSnack(null)} />
      <View style={{ height: spacing.xs }} />
    </Screen>
  );
}

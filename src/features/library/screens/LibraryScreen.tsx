import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, FlatList, RefreshControl, useWindowDimensions, View } from 'react-native';

import type { LibraryItem } from '../../../domain/library/types';
import { EmptyState, HeaderActions, IconButton, ListRow, Screen, TextButton } from '../../../ui/components';
import { ProgressBar, SearchBar, Snackbar, type SnackbarMessage } from '../../../ui/components/media';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { spacing } from '../../../ui/theme/tokens';
import { SourceCoverCard } from '../../shared/covers';
import type { TabScreenProps } from '../../shared/navigation';
import { useResumeChapter } from '../../shared/resume';
import { useServices, useSetting, useStoreVersion } from '../../shared/services';
import { LibrarySheet } from '../components/LibrarySheet';

export function LibraryScreen({ navigation, route }: TabScreenProps<'Library'>) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { library, refresher } = useServices();
  const { width } = useWindowDimensions();
  const [sort] = useSetting('library.sort');
  const [filter, setFilter] = useSetting('library.filter');
  const [mode] = useSetting('library.displayMode');
  const [badges] = useSetting('library.badges');
  const [showCount] = useSetting('library.showCount');
  const [colsPortrait] = useSetting('library.columnsPortrait');
  const [continueButton] = useSetting('library.continueButton');
  const resumeChapter = useResumeChapter();
  const [search, setSearch] = useState(route.params?.search ?? '');
  const [debounced, setDebounced] = useState(search);
  const [searching, setSearching] = useState(!!route.params?.search);
  const [sheet, setSheet] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [snack, setSnack] = useState<SnackbarMessage | null>(null);
  const version = useStoreVersion(library);
  const refresh = useSyncExternalStore(refresher.subscribe, refresher.getState);
  const listRef = useRef<FlatList<LibraryItem>>(null);
  const savedOffset = useRef(0);
  const offset = useRef(0);

  // Genre chips on details open the library with `genre:<name>` (LIB-04).
  const incoming = route.params?.search;
  const [seenIncoming, setSeenIncoming] = useState(incoming);
  if (incoming !== seenIncoming) {
    setSeenIncoming(incoming);
    if (incoming) {
      setSearch(incoming);
      setSearching(true);
    }
  }

  // LIB-04: debounce 150 ms; restore the scroll position when search clears.
  useEffect(() => {
    const h = setTimeout(() => setDebounced(search), 150);
    return () => clearTimeout(h);
  }, [search]);
  const wasSearching = useRef(false);
  useEffect(() => {
    if (debounced && !wasSearching.current) savedOffset.current = offset.current;
    if (!debounced && wasSearching.current) {
      requestAnimationFrame(() => listRef.current?.scrollToOffset({ offset: savedOffset.current, animated: false }));
    }
    wasSearching.current = !!debounced;
  }, [debounced]);

  const items = useMemo(() => {
    void version;
    return library.library({ sort, filter, sources: sourceFilter, search: debounced });
  }, [library, version, sort, filter, sourceFilter, debounced]);
  const sources = useMemo(() => {
    void version;
    return library.librarySources();
  }, [library, version]);
  const total = useMemo(() => {
    void version;
    return library.library({ sort, filter: { downloaded: 'ignore', unread: 'ignore', started: 'ignore', bookmarked: 'ignore', completed: 'ignore' }, sources: [], search: '' }).length;
  }, [library, version, sort]);

  const startRefresh = async () => {
    const summary = await refresher.start();
    if (!summary) return;
    const text = summary.cancelled
      ? t('library.refreshCancelled')
      : t('library.refreshSummary', { count: summary.newChapters, series: summary.updated.length }) +
        (summary.failures.length ? ` ${t('library.refreshFailures', { count: summary.failures.length })}` : '');
    setSnack({
      text,
      action: summary.failures.length
        ? { label: t('common.details'), onPress: () => Alert.alert(t('library.failedTitle'), summary.failures.map((f) => `${f.title}: ${f.error.code}`).join('\n')) }
        : undefined,
    });
  };

  useLayoutEffect(() => {
    navigation.setOptions({
      title: selected.size ? t('library.selected', { count: selected.size }) : showCount ? t('library.titleCount', { count: total }) : t('tab.library'),
      headerRight: () =>
        selected.size ? (
          <IconButton icon="close" label={t('common.cancel')} onPress={() => setSelected(new Set())} />
        ) : (
          <HeaderActions>
            <IconButton testID="lib-search" icon="magnify" label={t('library.search')} active={searching} onPress={() => setSearching((s) => !s)} />
            <IconButton testID="lib-sheet" icon="filter-variant" label={t('library.sheet')} onPress={() => setSheet(true)} />
            {refresh.status === 'running' ? (
              <IconButton testID="lib-cancel" icon="close-circle-outline" label={t('common.cancel')} onPress={() => refresher.cancel()} />
            ) : (
              <IconButton testID="lib-refresh" icon="refresh" label={t('library.refresh')} onPress={startRefresh} />
            )}
          </HeaderActions>
        ),
    });
  });

  const cols = colsPortrait || Math.max(2, Math.floor(width / 120));
  const cell = Math.floor((width - spacing.sm * 2) / cols);
  const open = (i: LibraryItem) =>
    selected.size ? toggle(i) : navigation.navigate('SeriesDetails', { mangaId: i.id, fromLibrary: true });
  // RDR-20: opens the chapter DET-05 picks.
  const continueReading = (i: LibraryItem) => {
    const c = resumeChapter(i.id);
    if (c) navigation.navigate('Reader', { mangaId: i.id, chapterId: c.id });
    else setSnack({ text: t('library.continueNone') });
  };
  const toggle = (i: LibraryItem) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(i.id)) n.delete(i.id);
      else n.add(i.id);
      return n;
    });
  const ids = [...selected];
  const clearSel = () => setSelected(new Set());

  const filtersActive = Object.values(filter).some((v) => v !== 'ignore') || sourceFilter.length > 0;
  const progress = refresh.status === 'running' ? refresh.progress : null;

  const empty =
    total === 0 ? (
      <EmptyState icon="bookshelf" title={t('library.empty.title')} action={{ label: t('library.empty.action'), onPress: () => navigation.navigate('Browse') }} />
    ) : debounced ? (
      <EmptyState icon="text-search" title={t('library.noMatch', { query: debounced })} />
    ) : filtersActive ? (
      <EmptyState
        icon="filter-variant-remove"
        title={t('library.filtered')}
        action={{
          label: t('library.clearFilters'),
          onPress: () => {
            setFilter({ downloaded: 'ignore', unread: 'ignore', started: 'ignore', bookmarked: 'ignore', completed: 'ignore' });
            setSourceFilter([]);
          },
        }}
      />
    ) : null;

  return (
    <Screen>
      {progress ? <ProgressBar progress={progress.total ? progress.done / progress.total : null} /> : null}
      {searching ? <SearchBar testID="library-search" value={search} onChangeText={setSearch} placeholder={t('library.searchPlaceholder')} autoFocus /> : null}
      {items.length === 0 ? (
        empty
      ) : (
        <FlatList
          ref={listRef}
          key={mode === 'list' ? 'list' : `grid-${cols}`}
          data={items}
          numColumns={mode === 'list' ? 1 : cols}
          keyExtractor={(i) => String(i.id)}
          onScroll={(e) => (offset.current = e.nativeEvent.contentOffset.y)}
          contentContainerStyle={{ padding: mode === 'list' ? 0 : spacing.sm, paddingBottom: 80 }}
          refreshControl={<RefreshControl refreshing={false} onRefresh={startRefresh} colors={[colors.primary]} />}
          renderItem={({ item }) => {
            const b = [
              ...(badges.unread && item.unreadCount ? [{ label: String(item.unreadCount), tone: 'accent' as const }] : []),
              ...(badges.downloaded && item.downloadedCount ? [{ label: String(item.downloadedCount), tone: 'primary' as const }] : []),
              ...(badges.local && item.sourceId === 'local' ? [{ label: t('library.local'), tone: 'muted' as const }] : []),
              ...(item.sourceMissing ? [{ label: t('library.missing'), tone: 'muted' as const }] : []),
            ];
            if (mode === 'list') {
              return (
                <ListRow
                  testID={`lib-item-${item.id}`}
                  title={item.title}
                  subtitle={[item.sourceName, item.unreadCount ? t('library.unread', { count: item.unreadCount }) : null].filter(Boolean).join(' · ')}
                  onPress={() => open(item)}
                  onLongPress={() => toggle(item)}
                  trailing={
                    continueButton && item.unreadCount > 0 && !selected.size ? (
                      <TextButton testID={`lib-continue-${item.id}`} label={t('library.continue')} onPress={() => continueReading(item)} />
                    ) : undefined
                  }
                />
              );
            }
            return (
              <SourceCoverCard
                sourceId={item.sourceId}
                testID={`lib-item-${item.id}`}
                width={cell}
                title={mode === 'cover' ? '' : item.title}
                coverUrl={item.coverUrl}
                badges={b}
                selected={selected.has(item.id)}
                action={
                  continueButton && item.unreadCount > 0 && !selected.size
                    ? { label: t('library.continue'), onPress: () => continueReading(item), testID: `lib-continue-${item.id}` }
                    : undefined
                }
                onPress={() => open(item)}
                onLongPress={() => toggle(item)}
              />
            );
          }}
        />
      )}
      {selected.size ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-around', padding: spacing.sm, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
          <TextButton testID="lib-sel-read" label={t('details.markRead')} onPress={() => { library.setSeriesRead(ids, true); clearSel(); }} />
          <TextButton testID="lib-sel-unread" label={t('details.markUnread')} onPress={() => { library.setSeriesRead(ids, false); clearSel(); }} />
          <TextButton
            testID="lib-sel-remove"
            label={t('details.remove')}
            onPress={() =>
              Alert.alert(t('library.removeTitle', { count: ids.length }), t('library.removeMessage'), [
                { text: t('common.cancel'), style: 'cancel' },
                { text: t('details.remove'), style: 'destructive', onPress: () => { library.setInLibrary(ids, false); clearSel(); } },
              ])
            }
          />
        </View>
      ) : null}
      <LibrarySheet visible={sheet} onClose={() => setSheet(false)} sources={sources} sourceFilter={sourceFilter} onSourceFilter={setSourceFilter} />
      <Snackbar message={snack} onHide={() => setSnack(null)} />
    </Screen>
  );
}

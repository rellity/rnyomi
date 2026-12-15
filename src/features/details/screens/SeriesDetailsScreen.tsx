import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, View } from 'react-native';

import { nextUnread } from '../../../domain/downloads/automation';
import type { DownloadRow } from '../../../domain/downloads/types';
import { displayChapters, formatNumber, previousInReadingOrder, resumeState } from '../../../domain/library/chapters';
import type { Chapter, ChapterFilter, ChapterSort } from '../../../domain/library/types';
import { ActionTile, Button, ErrorRow, HeaderActions, IconButton, type IconName, Screen, Text, TextButton } from '../../../ui/components';
import { Chip, Snackbar, type SnackbarMessage } from '../../../ui/components/media';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { radius, spacing } from '../../../ui/theme/tokens';
import { CategoryPicker } from '../../shared/CategoryPicker';
import { SourceCoverImage } from '../../shared/covers';
import { describeError } from '../../shared/errors';
import { ErrorState } from '../../shared/ErrorState';
import type { RootScreenProps } from '../../shared/navigation';
import { formatDuration } from '../../shared/formatDuration';
import { useServices, useSetting, useStoreVersion } from '../../shared/services';
import { ChapterSheet } from '../components/ChapterSheet';
import { useSeriesDetails } from '../useSeriesDetails';

/** Opacity of the bands that fade the backdrop into the page, top to bottom. */
const FADE = Array.from({ length: 20 }, (_, i) => ((i + 1) / 20) ** 1.6);

const STATUS_ICONS: Partial<Record<string, IconName>> = {
  ongoing: 'clock-outline',
  completed: 'check-all',
  hiatus: 'pause-circle-outline',
  cancelled: 'close-circle-outline',
  licensed: 'copyright',
};

function MetaLine({ icon, text }: { icon: IconName; text: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <MaterialCommunityIcons name={icon} size={16} color={colors.textMuted} />
      <Text variant="caption" muted numberOfLines={1} style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}

export function SeriesDetailsScreen(props: RootScreenProps<'SeriesDetails'>) {
  const { series } = useServices();
  const { mangaId, source, url } = props.route.params;
  // Deep links carry (source, url); resolve to the one row for that pair (DAT-03).
  const id = useMemo(() => mangaId ?? (source && url ? series.open(source, { url, title: url }) : null), [mangaId, source, url, series]);
  if (id === null) return <Screen><ErrorState error={new Error('missing series')} /></Screen>;
  return <Details {...props} mangaId={id} />;
}

function Details({ route, navigation, mangaId }: RootScreenProps<'SeriesDetails'> & { mangaId: number }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { library, sources, series: service, downloads, downloadQueue } = useServices();
  const dlVersion = useStoreVersion(downloadQueue);
  const [snack, setSnack] = useState<SnackbarMessage | null>(null);
  const onNew = useCallback((n: number) => setSnack({ text: t('details.newChapters', { count: n }) }), [t]);
  const { series, chapters, refresh, run } = useSeriesDetails(mangaId, !!route.params.fromLibrary, onNew);
  const [globalSort, setGlobalSort] = useSetting('details.chapterSort');
  const [globalFilter, setGlobalFilter] = useSetting('details.chapterFilter');
  const [display] = useSetting('details.chapterDisplay');
  const [sheet, setSheet] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const downloadMenuRef = useRef<() => void>(() => {});

  const sourceInfo = series ? sources.info(series.sourceId) : null;
  const isLocal = series?.sourceId === 'local';
  const rows = useMemo(() => {
    void dlVersion;
    return new Map<number, DownloadRow>(chapters.map((c) => [c.id, downloadQueue.get(c.id)]).filter((e): e is [number, DownloadRow] => !!e[1]));
  }, [downloadQueue, chapters, dlVersion]);

  const downloadMenu = () => {
    const pick = (n: number) => downloads.enqueue(nextUnread(chapters, n).map((c) => c.id));
    Alert.alert(t('details.download'), undefined, [
      { text: t('details.downloadNext', { count: 1 }), onPress: () => pick(1) },
      { text: t('details.downloadNext', { count: 5 }), onPress: () => pick(5) },
      { text: t('details.downloadNext', { count: 10 }), onPress: () => pick(10) },
      { text: t('details.downloadUnread'), onPress: () => pick(Number.MAX_SAFE_INTEGER) },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  };
  useEffect(() => {
    downloadMenuRef.current = downloadMenu;
  });

  useLayoutEffect(() => {
    navigation.setOptions({
      title: selected.size ? t('details.selected', { count: selected.size }) : '',
      headerRight: () =>
        selected.size ? (
          <IconButton icon="close" label={t('common.cancel')} onPress={() => setSelected(new Set())} />
        ) : (
          <HeaderActions>
            {!isLocal ? <IconButton testID="download-menu" icon="download-outline" label={t('details.download')} onPress={downloadMenuRef.current} /> : null}
            <IconButton testID="chapter-sheet" icon="filter-variant" label={t('details.chapterSheet')} onPress={() => setSheet(true)} />
          </HeaderActions>
        ),
    });
  }, [navigation, selected.size, t, isLocal]);

  // DET-01: per-series settings override the global defaults.
  const sort: ChapterSort = series?.chapterSort ?? globalSort;
  const filter: ChapterFilter = series?.chapterFilter ?? globalFilter;
  const list = useMemo(() => displayChapters(chapters, sort, filter), [chapters, sort, filter]);
  const resume = useMemo(() => resumeState(chapters), [chapters]);

  if (!series) return <Screen><ErrorState error={new Error('missing series')} /></Screen>;

  const hasData = series.detailsFetchedAt > 0 || chapters.length > 0;
  if (!hasData && refresh.status === 'error') {
    return (
      <Screen>
        <ErrorState error={refresh.error} sourceName={sourceInfo?.name} onRetry={run} />
      </Screen>
    );
  }

  const toggleLibrary = async () => {
    if (series.inLibrary) {
      const downloaded = !isLocal && chapters.some((c) => c.downloaded);
      const remove = () => library.setInLibrary([mangaId], false);
      if (downloaded) {
        Alert.alert(t('details.removeTitle'), t('details.removeDownloads'), [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('details.remove'), style: 'destructive', onPress: remove },
          {
            text: t('details.removeAndDelete'),
            style: 'destructive',
            onPress: () => {
              remove();
              void downloads.deleteDownloads(chapters.filter((c) => c.downloaded).map((c) => c.id));
            },
          },
        ]);
      } else remove();
      return;
    }
    const { duplicate } = await service.addToLibrary(mangaId);
    if (duplicate) setSnack({ text: t('details.duplicate', { title: duplicate.title, source: duplicate.sourceName }) });
    // LIB-14: with categories set up, ask which ones it goes in.
    if (library.categories().length > 0) setPicking(true);
  };

  const openWeb = async () => {
    try {
      const u = await sources.get(series.sourceId).getWebUrl({ url: series.url });
      if (u) navigation.navigate('WebView', { url: u, title: series.title });
    } catch {
      // No web URL: nothing to open.
    }
  };

  const read = (c: Chapter) => navigation.navigate('Reader', { mangaId, chapterId: c.id });

  const dlButton = (c: Chapter) => {
    if (isLocal) return null;
    const r = rows.get(c.id);
    if (!r) return <TextButton testID={`dl-${c.id}`} label="↓" onPress={() => downloads.enqueue([c.id])} />;
    if (r.state === 'done') return null;
    if (r.state === 'error') return <TextButton testID={`dl-retry-${c.id}`} label={t('common.retry')} onPress={() => downloads.enqueue([c.id])} />;
    const label = r.state === 'downloading' && r.pagesTotal ? `${r.pagesDone}/${r.pagesTotal}` : t('details.queued');
    return <TextButton testID={`dl-cancel-${c.id}`} label={`${label} ✕`} onPress={() => void downloads.cancel([c.id])} />;
  };
  const toggleSel = (c: Chapter) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(c.id)) n.delete(c.id);
      else n.add(c.id);
      return n;
    });
  const selList = chapters.filter((c) => selected.has(c.id));
  const done = () => setSelected(new Set());

  const fabLabel =
    resume.kind === 'start'
      ? t('details.start')
      : resume.kind === 'again'
        ? t('details.readAgain')
        : resume.kind === 'resume'
          ? t('details.resume', { name: resume.chapter.number >= 0 ? formatNumber(resume.chapter.number) : resume.chapter.name })
          : null;

  const credits = [series.author, series.artist && series.artist !== series.author ? series.artist : null].filter(Boolean).join(' · ');
  const header = (
    <View>
      {series.coverUrl ? (
        // Backdrop: the cover, faded into the background (no gradient library, so stacked bands).
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 260, overflow: 'hidden' }}>
          <SourceCoverImage sourceId={series.sourceId} url={series.coverUrl} style={{ width: '100%', height: 260, opacity: 0.35 }} />
          <View style={{ position: 'absolute', inset: 0, backgroundColor: colors.background, opacity: 0.45 }} />
          {FADE.map((o, i) => (
            <View key={i} style={{ position: 'absolute', left: 0, right: 0, bottom: (FADE.length - 1 - i) * 8, height: 8, backgroundColor: colors.background, opacity: o }} />
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', padding: spacing.lg, paddingTop: spacing.xl, gap: spacing.lg }}>
        <View style={{ width: 116, height: 168, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surfaceRaised, elevation: 6, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 4 } }}>
          {series.coverUrl ? <SourceCoverImage sourceId={series.sourceId} url={series.coverUrl} style={{ width: 116, height: 168 }} /> : null}
        </View>
        <View style={{ flex: 1, gap: 6, justifyContent: 'flex-end' }}>
          <Text variant="title" selectable numberOfLines={4} style={{ fontSize: 20, lineHeight: 26 }}>
            {series.title}
          </Text>
          {credits ? (
            <Text muted numberOfLines={2}>
              {credits}
            </Text>
          ) : null}
          <MetaLine icon={STATUS_ICONS[series.status] ?? 'help-circle-outline'} text={t(`status.${series.status}`)} />
          <MetaLine
            icon={sourceInfo && !sourceInfo.available ? 'alert-circle-outline' : 'web'}
            text={[sourceInfo?.name ?? series.sourceId, sourceInfo && !sourceInfo.available ? t('details.sourceMissing') : null].filter(Boolean).join(' · ')}
          />
          {series.readDurationMs > 0 ? (
            <Text testID="details-read-time" variant="caption" muted>
              {t('details.readFor', { time: formatDuration(t, series.readDurationMs) })}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.md }}>
        <ActionTile
          testID="library-toggle"
          icon={series.inLibrary ? 'heart' : 'heart-outline'}
          active={series.inLibrary}
          label={series.inLibrary ? t('details.inLibrary') : t('details.addToLibrary')}
          onPress={toggleLibrary}
        />
        {sourceInfo?.available ? <ActionTile icon="earth" label={t('details.webView')} onPress={openWeb} /> : null}
        {series.inLibrary ? (
          <ActionTile testID="details-categories" icon="label-multiple-outline" label={t('details.categories')} onPress={() => setPicking(true)} />
        ) : null}
        {series.inLibrary && !isLocal ? (
          <ActionTile testID="migrate" icon="swap-horizontal" label={t('details.migrate')} onPress={() => navigation.navigate('Migrate', { mangaId: series.id })} />
        ) : null}
      </View>
      {series.description ? (
        <Pressable accessibilityRole="button" onPress={() => setExpanded((e) => !e)} style={{ padding: spacing.lg }}>
          <Text numberOfLines={expanded ? undefined : 3}>{series.description}</Text>
          <Text variant="caption" style={{ color: colors.primary }}>
            {expanded ? t('details.less') : t('details.more')}
          </Text>
        </Pressable>
      ) : null}
      {series.genres.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg }}>
          {series.genres.map((g) => (
            <Chip key={g} label={g} onPress={() => navigation.navigate('Tabs', { screen: 'Library', params: { search: `genre:${g}` } })} />
          ))}
        </View>
      ) : null}
      {refresh.status === 'error' ? (
        <ErrorRow
          message={describeError(t, refresh.error, sourceInfo?.name).message}
          actions={[
            { label: t('common.retry'), onPress: run },
            ...((refresh.error as { code?: string }).code === 'CHALLENGE' || (refresh.error as { code?: string }).code === 'LOGIN_REQUIRED'
              ? [{ label: t('common.openInWebView'), onPress: openWeb }]
              : []),
          ]}
        />
      ) : null}
      <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm }}>
        <Text variant="heading">
          {t('details.chapters', { count: list.length })}
        </Text>
      </View>
      {refresh.status === 'refreshing' && chapters.length === 0 ? <ActivityIndicator color={colors.primary} /> : null}
    </View>
  );

  return (
    <Screen>
      <FlatList
        testID="chapter-list"
        data={list}
        keyExtractor={(c) => String(c.id)}
        ListHeaderComponent={header}
        refreshControl={<RefreshControl refreshing={refresh.status === 'refreshing' && chapters.length > 0} onRefresh={run} colors={[colors.primary]} />}
        ListEmptyComponent={refresh.status === 'refreshing' ? undefined : <Text muted style={{ padding: spacing.lg }}>{t('details.noChapters')}</Text>}
        renderItem={({ item: c }) => (
          <Pressable
            testID={`chapter-${c.id}`}
            accessibilityRole="button"
            accessibilityState={{ selected: selected.has(c.id) }}
            onPress={() => (selected.size ? toggleSel(c) : read(c))}
            onLongPress={() => toggleSel(c)}
            style={{
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.md,
              minHeight: 56,
              backgroundColor: selected.has(c.id) ? colors.surfaceRaised : undefined,
              opacity: c.read ? 0.55 : 1,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ fontWeight: c.read ? '400' : '500' }}>
              {c.bookmark ? '★ ' : ''}
              {display === 'number' && c.number >= 0 ? t('details.chapterN', { n: formatNumber(c.number) }) : c.name}
            </Text>
            <Text variant="caption" muted numberOfLines={1}>
              {[c.uploadDate ? new Date(c.uploadDate).toLocaleDateString() : null, c.scanlator, !c.read && c.lastPageRead > 0 ? t('details.page', { n: c.lastPageRead + 1 }) : null, c.readDurationMs > 0 ? formatDuration(t, c.readDurationMs) : null, c.downloaded ? t('details.downloaded') : null, c.removedAt ? t('details.removedFromSource') : null]
                .filter(Boolean)
                .join(' · ')}
            </Text>
            </View>
            {dlButton(c)}
            </View>
          </Pressable>
        )}
        contentContainerStyle={{ paddingBottom: 96 }}
      />
      {selected.size ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', padding: spacing.sm, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border }}>
          <TextButton testID="sel-read" label={t('details.markRead')} onPress={() => { library.setRead([...selected], true); done(); }} />
          <TextButton testID="sel-unread" label={t('details.markUnread')} onPress={() => { library.setRead([...selected], false); done(); }} />
          <TextButton testID="sel-bookmark" label={selList.every((c) => c.bookmark) ? t('details.unbookmark') : t('details.bookmark')} onPress={() => { library.setBookmark([...selected], !selList.every((c) => c.bookmark)); done(); }} />
          {!isLocal && selList.some((c) => !c.downloaded) ? (
            <TextButton testID="sel-download" label={t('details.download')} onPress={() => { downloads.enqueue(selList.filter((c) => !c.downloaded).map((c) => c.id)); done(); }} />
          ) : null}
          {!isLocal && selList.some((c) => c.downloaded) ? (
            <TextButton testID="sel-delete" label={t('details.deleteDownload')} onPress={() => { void downloads.deleteDownloads(selList.filter((c) => c.downloaded).map((c) => c.id)); done(); }} />
          ) : null}
          {selected.size === 1 ? (
            <TextButton testID="sel-previous" label={t('details.markPrevious')} onPress={() => { library.setRead(previousInReadingOrder(chapters, [...selected][0]!).map((c) => c.id), true); done(); }} />
          ) : null}
        </View>
      ) : fabLabel && resume.kind !== 'none' ? (
        <View style={{ position: 'absolute', end: spacing.lg, bottom: spacing.lg }}>
          <Button testID="fab" icon="play" label={fabLabel} onPress={() => read(resume.chapter)} />
        </View>
      ) : null}
      <ChapterSheet
        visible={sheet}
        sort={sort}
        filter={filter}
        onClose={() => setSheet(false)}
        onChange={(s, f) => library.setChapterSort(mangaId, s, f)}
        onSetDefault={() => {
          setGlobalSort(sort);
          setGlobalFilter({ unread: filter.unread ?? 'ignore', downloaded: filter.downloaded ?? 'ignore', bookmarked: filter.bookmarked ?? 'ignore' });
          library.setChapterSort(mangaId, null, null);
          setSheet(false);
        }}
      />
      <CategoryPicker
        mangaIds={picking ? [mangaId] : []}
        onClose={() => setPicking(false)}
        onEdit={() => {
          setPicking(false);
          navigation.navigate('Categories');
        }}
      />
      <Snackbar message={snack} onHide={() => setSnack(null)} />
    </Screen>
  );
}

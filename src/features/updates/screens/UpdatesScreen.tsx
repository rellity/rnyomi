import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, RefreshControl, SectionList, View } from 'react-native';

import { formatNumber } from '../../../domain/library/chapters';
import type { UpdateEntry } from '../../../domain/library/types';
import { dayGroup } from '../../../domain/reader/rules';
import { EmptyState, HeaderActions, IconButton, SectionHeader, Text } from '../../../ui/components';
import { Snackbar, type SnackbarMessage } from '../../../ui/components/media';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { radius, spacing } from '../../../ui/theme/tokens';
import { SourceCoverImage } from '../../shared/covers';
import type { TabScreenProps } from '../../shared/navigation';
import { useServices, useStoreVersion } from '../../shared/services';

const PAGE = 100;

/** Updates tab (LIB-12): chapters found by library refreshes, newest first, grouped by day. */
export function UpdatesScreen({ navigation }: TabScreenProps<'Updates'>) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const { library, refresher, downloads, downloadQueue } = useServices();
  const version = useStoreVersion(library);
  const queueVersion = useStoreVersion(downloadQueue);
  const refresh = useSyncExternalStore(refresher.subscribe, refresher.getState);
  const [limit, setLimit] = useState(PAGE);
  const [snack, setSnack] = useState<SnackbarMessage | null>(null);

  const rows = useMemo(() => {
    void version;
    void queueVersion;
    return library.updates({ limit, offset: 0 });
  }, [library, version, queueVersion, limit]);

  const [now] = useState(Date.now);
  const sections = useMemo(() => {
    const out: { title: string; data: UpdateEntry[] }[] = [];
    for (const r of rows) {
      const g = dayGroup(r.dateFetched, now);
      const title =
        g.kind === 'today'
          ? t('history.today')
          : g.kind === 'yesterday'
            ? t('history.yesterday')
            : g.kind === 'weekday'
              ? new Date(r.dateFetched).toLocaleDateString(i18n.language, { weekday: 'long' })
              : g.date.toLocaleDateString(i18n.language);
      const last = out[out.length - 1];
      if (last?.title === title) last.data.push(r);
      else out.push({ title, data: [r] });
    }
    return out;
  }, [rows, now, t, i18n.language]);

  const startRefresh = async () => {
    const summary = await refresher.start();
    if (!summary || summary.cancelled) return;
    setSnack({ text: t('library.refreshSummary', { count: summary.newChapters, series: summary.updated.length }) });
  };

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <HeaderActions>
          {refresh.status === 'running' ? (
            <IconButton testID="upd-cancel" icon="close-circle-outline" label={t('common.cancel')} onPress={() => refresher.cancel()} />
          ) : (
            <IconButton testID="upd-refresh" icon="refresh" label={t('library.refresh')} onPress={() => void startRefresh()} />
          )}
        </HeaderActions>
      ),
    });
  });

  const toggleRead = (r: UpdateEntry) => {
    library.setRead([r.chapterId], !r.read);
    setSnack({ text: r.read ? t('updates.markedUnread') : t('updates.markedRead') });
  };

  const downloadButton = (r: UpdateEntry) => {
    switch (r.download) {
      case 'done':
        return <IconButton testID={`upd-downloaded-${r.chapterId}`} icon="check-circle" label={t('updates.downloaded')} onPress={() => undefined} disabled />;
      case 'queued':
      case 'downloading':
        return <ActivityIndicator testID={`upd-downloading-${r.chapterId}`} color={colors.primary} style={{ width: 40 }} />;
      case 'error':
        return <IconButton testID={`upd-retry-${r.chapterId}`} icon="alert-circle-outline" label={t('common.retry')} onPress={() => downloads.enqueue([r.chapterId])} />;
      default:
        return <IconButton testID={`upd-download-${r.chapterId}`} icon="download-outline" label={t('updates.download')} onPress={() => downloads.enqueue([r.chapterId])} />;
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {refresh.status === 'running' ? (
        <Text testID="upd-progress" variant="caption" muted style={{ paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}>
          {t('updates.checking', { done: refresh.progress.done, total: refresh.progress.total })}
        </Text>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState icon="update" title={t('updates.empty.title')} message={t('updates.empty.message')} />
      ) : (
        <SectionList
          testID="updates-list"
          sections={sections}
          keyExtractor={(r) => String(r.chapterId)}
          renderSectionHeader={({ section }) => <SectionHeader title={section.title} />}
          stickySectionHeadersEnabled={false}
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (rows.length >= limit) setLimit((l) => l + PAGE);
          }}
          refreshControl={<RefreshControl refreshing={false} onRefresh={() => void startRefresh()} colors={[colors.primary]} />}
          renderItem={({ item }) => {
            const chapter = item.chapterNumber >= 0 ? t('updates.chapter', { number: formatNumber(item.chapterNumber) }) : item.chapterName;
            return (
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, opacity: item.read ? 0.5 : 1 }}>
                <Pressable
                  testID={`upd-cover-${item.chapterId}`}
                  accessibilityRole="button"
                  accessibilityLabel={item.title}
                  onPress={() => navigation.navigate('SeriesDetails', { mangaId: item.mangaId })}
                >
                  {item.coverUrl ? (
                    <SourceCoverImage sourceId={item.sourceId} url={item.coverUrl} style={{ width: 40, height: 56, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised }} />
                  ) : (
                    <View style={{ width: 40, height: 56, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised }} />
                  )}
                </Pressable>
                <Pressable
                  testID={`upd-row-${item.chapterId}`}
                  accessibilityRole="button"
                  accessibilityHint={t('updates.longPressHint')}
                  style={{ flex: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.md }}
                  onPress={() => navigation.navigate('Reader', { mangaId: item.mangaId, chapterId: item.chapterId })}
                  onLongPress={() => toggleRead(item)}
                >
                  <Text numberOfLines={1}>{item.title}</Text>
                  <Text variant="caption" muted numberOfLines={1}>
                    {chapter}
                    {item.chapterNumber >= 0 && item.chapterName && item.chapterName !== chapter ? ` · ${item.chapterName}` : ''}
                  </Text>
                </Pressable>
                {downloadButton(item)}
              </View>
            );
          }}
        />
      )}
      <Snackbar message={snack} onHide={() => setSnack(null)} />
    </View>
  );
}

import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, SectionList, View } from 'react-native';

import { moveWithinSeries } from '../../../domain/downloads/automation';
import type { DownloadRow } from '../../../domain/downloads/types';
import { Button, EmptyState, IconButton, Screen, SectionHeader, Text, TextButton } from '../../../ui/components';
import { ProgressBar } from '../../../ui/components/media';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { spacing } from '../../../ui/theme/tokens';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices, useStoreVersion } from '../../shared/services';
import { DraggableRow } from '../components/DraggableRow';

/** More › Download queue (downloads.md › Queue screen). */
export function DownloadQueueScreen({ navigation }: RootScreenProps<'DownloadQueue'>) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { downloads, downloadQueue } = useServices();
  const version = useStoreVersion(downloadQueue);
  const status = useSyncExternalStore(downloads.subscribe, downloads.getStatus);
  const queue = useMemo(() => {
    void version;
    return downloadQueue.queue();
  }, [downloadQueue, version]);

  // Grouped by series, in queue order of each series' first item.
  const sections = useMemo(() => {
    const out: { mangaId: number; title: string; data: DownloadRow[] }[] = [];
    for (const r of queue) {
      const s = out.find((x) => x.mangaId === r.mangaId);
      if (s) s.data.push(r);
      else out.push({ mangaId: r.mangaId, title: r.seriesTitle, data: [r] });
    }
    return out;
  }, [queue]);

  const sortBy = (key: 'number' | 'date') => {
    const sorted = [...queue].sort((a, b) =>
      a.mangaId !== b.mangaId ? 0 : key === 'number' ? a.chapterNumber - b.chapterNumber : a.uploadDate - b.uploadDate,
    );
    downloadQueue.reorder(sorted.map((r) => r.chapterId));
  };

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <IconButton
          testID="queue-more"
          icon="dots-vertical"
          label={t('queue.more')}
          onPress={() =>
            Alert.alert(t('queue.title'), undefined, [
              { text: t('queue.retryFailed'), onPress: () => downloads.retryFailed() },
              { text: t('queue.sortNumber'), onPress: () => sortBy('number') },
              { text: t('queue.sortDate'), onPress: () => sortBy('date') },
              {
                text: t('queue.clear'),
                style: 'destructive',
                onPress: () =>
                  Alert.alert(t('queue.clearTitle'), undefined, [
                    { text: t('common.cancel'), style: 'cancel' },
                    { text: t('queue.clear'), style: 'destructive', onPress: () => void downloads.clearQueue() },
                  ]),
              },
              { text: t('common.cancel'), style: 'cancel' },
            ])
          }
        />
      ),
    });
  });

  const itemMenu = (r: DownloadRow) =>
    Alert.alert(r.chapterName, undefined, [
      { text: t('queue.top'), onPress: () => downloadQueue.move([r.chapterId], 'top') },
      { text: t('queue.bottom'), onPress: () => downloadQueue.move([r.chapterId], 'bottom') },
      { text: t('queue.cancel'), style: 'destructive', onPress: () => void downloads.cancel([r.chapterId]) },
      { text: t('common.cancel'), style: 'cancel' },
    ]);

  const seriesMenu = (s: { title: string; data: DownloadRow[] }) =>
    Alert.alert(s.title, undefined, [
      { text: t('queue.seriesTop'), onPress: () => downloadQueue.move(s.data.map((r) => r.chapterId), 'top') },
      { text: t('queue.seriesCancel'), style: 'destructive', onPress: () => void downloads.cancel(s.data.map((r) => r.chapterId)) },
      { text: t('common.cancel'), style: 'cancel' },
    ]);

  const banner = status.waiting ? t(`queue.waiting.${status.waiting}`) : status.paused ? t('queue.paused') : null;

  return (
    <Screen>
      {banner ? (
        <Text testID="queue-banner" style={{ padding: spacing.md, backgroundColor: colors.surfaceRaised }}>
          {banner}
        </Text>
      ) : null}
      {queue.length === 0 ? (
        <EmptyState icon="download-off-outline" title={t('queue.empty')} />
      ) : (
        <SectionList
          testID="queue-list"
          sections={sections}
          keyExtractor={(r) => String(r.chapterId)}
          renderSectionHeader={({ section }) => (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <SectionHeader title={section.title} />
              <TextButton testID={`queue-series-${section.mangaId}`} label="⋯" onPress={() => seriesMenu(section)} />
            </View>
          )}
          renderItem={({ item: r }) => (
            <DraggableRow
              testID={`queue-row-${r.chapterId}`}
              handleLabel={t('queue.drag', { name: r.chapterName })}
              onMove={(rows) => downloadQueue.reorder(moveWithinSeries(downloadQueue.queue(), r.chapterId, rows))}
            >
              <View testID={`queue-item-${r.chapterId}`} style={{ paddingEnd: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1}>{r.chapterName}</Text>
                    <Text variant="caption" muted>
                      {[t(`queue.state.${r.state}`), r.pagesTotal ? `${r.pagesDone}/${r.pagesTotal}` : null, r.error ? t(`error.${r.error}`, { defaultValue: r.error, source: r.sourceId }) : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  <TextButton testID={`queue-menu-${r.chapterId}`} label="⋯" onPress={() => itemMenu(r)} />
                </View>
                {r.state === 'downloading' ? <ProgressBar progress={r.pagesTotal ? r.pagesDone / r.pagesTotal : null} /> : null}
              </View>
            </DraggableRow>
          )}
        />
      )}
      <View style={{ padding: spacing.md, gap: spacing.sm }}>
        <Text variant="caption" muted>
          {t('queue.notice')}
        </Text>
        {queue.length ? (
          status.paused ? (
            <Button testID="queue-resume" label={t('queue.resume')} onPress={() => downloads.resume()} />
          ) : (
            <Button testID="queue-pause" kind="secondary" label={t('queue.pause')} onPress={() => downloads.pause()} />
          )
        ) : null}
      </View>
    </Screen>
  );
}

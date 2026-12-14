import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, SectionList, View } from 'react-native';

import { formatNumber } from '../../../domain/library/chapters';
import type { HistoryEntry } from '../../../domain/library/types';
import { dayGroup } from '../../../domain/reader/rules';
import { Button, EmptyState, HeaderActions, IconButton, ListRow, Screen, SectionHeader, SwitchRow, Tag, Text, TextButton } from '../../../ui/components';
import { SearchBar, Sheet, Snackbar, type SnackbarMessage } from '../../../ui/components/media';
import { useTheme } from '../../../ui/theme/ThemeContext';
import { radius, spacing } from '../../../ui/theme/tokens';
import { SourceCoverImage } from '../../shared/covers';
import type { TabScreenProps } from '../../shared/navigation';
import { useResumeChapter } from '../../shared/resume';
import { formatDuration } from '../../shared/formatDuration';
import { useServices, useSetting, useStoreVersion } from '../../shared/services';

const PAGE = 50;

/** History tab (docs/spec/05-features/history.md, HIS-01..04). */
export function HistoryScreen({ navigation }: TabScreenProps<'History'>) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const { library } = useServices();
  const [incognito] = useSetting('reader.incognito');
  const resumeChapter = useResumeChapter();
  const version = useStoreVersion(library);
  const [limit, setLimit] = useState(PAGE);
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [removing, setRemoving] = useState<HistoryEntry | null>(null);
  const [removeAll, setRemoveAll] = useState(false);
  const [snack, setSnack] = useState<SnackbarMessage | null>(null);

  useEffect(() => {
    const h = setTimeout(() => setDebounced(search), 150);
    return () => clearTimeout(h);
  }, [search]);

  const rows = useMemo(() => {
    void version;
    return library.history({ search: debounced, limit, offset: 0 });
  }, [library, version, debounced, limit]);
  const totalMs = useMemo(() => {
    void version;
    return library.totalReadMs();
  }, [library, version]);

  const [now] = useState(Date.now);
  const sections = useMemo(() => {
    const out: { title: string; data: HistoryEntry[] }[] = [];
    for (const r of rows) {
      const g = dayGroup(r.lastReadAt, now);
      const title =
        g.kind === 'today'
          ? t('history.today')
          : g.kind === 'yesterday'
            ? t('history.yesterday')
            : g.kind === 'weekday'
              ? new Date(r.lastReadAt).toLocaleDateString(i18n.language, { weekday: 'long' })
              : g.date.toLocaleDateString(i18n.language);
      const last = out[out.length - 1];
      if (last?.title === title) last.data.push(r);
      else out.push({ title, data: [r] });
    }
    return out;
  }, [rows, now, t, i18n.language]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <HeaderActions>
          <IconButton testID="his-search" icon="magnify" label={t('history.search')} onPress={() => setSearching((s) => !s)} />
          <IconButton
            testID="his-clear"
            icon="delete-sweep-outline"
            label={t('history.clear')}
            onPress={() =>
              Alert.alert(t('history.clearTitle'), t('history.clearMessage'), [
                { text: t('common.cancel'), style: 'cancel' },
                { text: t('history.clear'), style: 'destructive', onPress: () => library.clearHistory() },
              ])
            }
          />
        </HeaderActions>
      ),
    });
  });

  const resume = (e: HistoryEntry) => {
    const target = resumeChapter(e.mangaId, e.chapterId);
    if (!target) {
      setSnack({ text: t('history.noNext') });
      navigation.navigate('SeriesDetails', { mangaId: e.mangaId });
      return;
    }
    if (e.sourceMissing && !target.downloaded) {
      setSnack({ text: t('history.needsDownload') });
      return;
    }
    navigation.navigate('Reader', { mangaId: e.mangaId, chapterId: target.id });
  };

  const confirmRemove = () => {
    if (!removing) return;
    if (removeAll) library.removeSeriesHistory(removing.mangaId);
    else library.removeHistory([removing.chapterId]);
    setRemoving(null);
    setRemoveAll(false);
  };

  const empty = debounced ? (
    <EmptyState icon="text-search" title={t('history.noMatch', { query: debounced })} />
  ) : (
    <EmptyState icon={incognito ? 'incognito' : 'history'} title={t('history.empty.title')} message={incognito ? t('history.empty.incognito') : undefined} />
  );

  return (
    <Screen>
      {searching ? <SearchBar testID="history-search" value={search} onChangeText={setSearch} placeholder={t('history.searchPlaceholder')} autoFocus /> : null}
      {totalMs > 0 ? (
        <Text testID="history-total" variant="caption" muted style={{ paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}>
          {t('history.total', { time: formatDuration(t, totalMs) })}
        </Text>
      ) : null}
      {rows.length === 0 ? (
        empty
      ) : (
        <SectionList
          testID="history-list"
          sections={sections}
          keyExtractor={(r) => String(r.mangaId)}
          renderSectionHeader={({ section }) => <SectionHeader title={section.title} />}
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (rows.length >= limit) setLimit((l) => l + PAGE);
          }}
          renderItem={({ item }) => {
            const time = new Date(item.lastReadAt).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' });
            const chapter = item.chapterNumber >= 0 ? formatNumber(item.chapterNumber) : item.chapterName;
            return (
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                {item.coverUrl ? (
                  <SourceCoverImage sourceId={item.sourceId} url={item.coverUrl} style={{ width: 40, height: 56, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised }} />
                ) : (
                  <View style={{ width: 40, height: 56, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised }} />
                )}
                <Pressable
                  testID={`his-row-${item.mangaId}`}
                  accessibilityRole="button"
                  style={{ flex: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.md }}
                  onPress={() => navigation.navigate('SeriesDetails', { mangaId: item.mangaId })}
                >
                  <Text numberOfLines={2}>{item.title}</Text>
                  <Text variant="caption" muted>
                    {t('history.row', { chapter, time })}
                  </Text>
                  {item.readDurationMs > 0 ? (
                    <Text testID={`his-time-${item.mangaId}`} variant="caption" muted>
                      {t('history.readFor', { time: formatDuration(t, item.readDurationMs) })}
                    </Text>
                  ) : null}
                  {item.sourceMissing ? <Tag label={t('history.sourceMissing')} /> : null}
                </Pressable>
                <TextButton testID={`his-remove-${item.mangaId}`} label={t('history.remove')} onPress={() => setRemoving(item)} />
                <TextButton testID={`his-resume-${item.mangaId}`} label={t('history.resume')} onPress={() => resume(item)} />
              </View>
            );
          }}
        />
      )}
      <Sheet visible={!!removing} onClose={() => setRemoving(null)} title={t('history.removeTitle')}>
        <ListRow title={removing?.title ?? ''} />
        <SwitchRow testID="his-remove-all" title={t('history.removeAll')} value={removeAll} onValueChange={setRemoveAll} />
        <View style={{ padding: spacing.lg }}>
          <Button testID="his-remove-confirm" label={removeAll ? t('history.removeAll') : t('history.removeEntry')} onPress={confirmRemove} />
        </View>
      </Sheet>
      <Snackbar message={snack} onHide={() => setSnack(null)} />
    </Screen>
  );
}

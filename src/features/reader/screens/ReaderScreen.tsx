import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AppState,
  FlatList,
  Pressable,
  StatusBar,
  View,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

import type { ReaderPage } from '../../../domain/reader/pages';
import { isWebtoon } from '../../../domain/reader/rules';
import { tapAction, tapGrid, type TapAction } from '../../../domain/reader/layout';
import { Button, EmptyState, Text } from '../../../ui/components';
import { spacing } from '../../../ui/theme/tokens';
import { describeError } from '../../shared/errors';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices, useSetting } from '../../shared/services';
import { PageView } from '../components/PageView';
import { ReaderOverlay } from '../components/ReaderOverlay';
import { ReaderSettingsSheet } from '../components/ReaderSettingsSheet';
import { TransitionView } from '../components/TransitionView';
import { createReaderController } from '../controller';

type Item = { kind: 'prev' } | { kind: 'next' } | { kind: 'page'; page: ReaderPage };
type Viewable = { index?: number | null; item: Item };

const BACKGROUNDS = { black: '#000', gray: '#808080', white: '#fff', auto: '#000' } as const;
const ZONE_COLORS: Record<TapAction, string> = { prev: 'rgba(52,152,219,0.45)', next: 'rgba(46,204,113,0.45)', menu: 'rgba(0,0,0,0)' };

/** The reader (docs/spec/05-features/reader.md). Opened with (mangaId, chapterId), RDR-18. */
export function ReaderScreen({ route, navigation }: RootScreenProps<'Reader'>) {
  const { t } = useTranslation();
  const services = useServices();
  const [rc] = useState(() => createReaderController(services));
  const st = useSyncExternalStore(rc.subscribe, rc.getState);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [overlay, setOverlay] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [tapLayout] = useSetting('reader.tapLayout');
  const [tapInvert] = useSetting('reader.tapInvert');
  const [showZones] = useSetting('reader.showTapZonesOnOpen');
  const [zonesVisible, setZonesVisible] = useState(showZones);
  const [showPageNumber] = useSetting('reader.showPageNumber');
  const [background] = useSetting('reader.background');
  const [scaleType] = useSetting('reader.scaleType');
  const [fullscreen] = useSetting('reader.fullscreen');
  const [keepOn] = useSetting('reader.keepScreenOn');
  const [incognito] = useSetting('reader.incognito');
  const [sidePadding] = useSetting('reader.webtoonSidePadding');
  const list = useRef<FlatList<Item>>(null);
  const scrollY = useRef(0);

  const { mangaId, chapterId } = route.params ?? {};
  useEffect(() => {
    if (mangaId !== undefined && chapterId !== undefined) void rc.open(mangaId, chapterId);
    return () => rc.close(); // RDR-11: progress is written when leaving
  }, [rc, mangaId, chapterId]);

  // RDR-11: flush on background; duration counts only foreground time (RDR-13).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? rc.resume() : rc.pause()));
    return () => sub.remove();
  }, [rc]);

  useEffect(() => {
    if (!keepOn) return;
    void activateKeepAwakeAsync('reader').catch(() => {});
    return () => void deactivateKeepAwake('reader').catch(() => {});
  }, [keepOn]);

  useEffect(() => {
    if (!zonesVisible) return;
    const h = setTimeout(() => setZonesVisible(false), 1000);
    return () => clearTimeout(h);
  }, [zonesVisible]);

  const mode = st.mode;
  const webtoon = isWebtoon(mode);
  const horizontal = mode === 'paged_ltr' || mode === 'paged_rtl';
  const rtl = mode === 'paged_rtl';
  const items = useMemo<Item[]>(() => [{ kind: 'prev' }, ...st.pages.map((page) => ({ kind: 'page' as const, page })), { kind: 'next' }], [st.pages]);
  const load = useCallback((p: ReaderPage) => rc.image(p), [rc]);
  const sourceName = st.series ? (services.sources.info(st.series.sourceId)?.name ?? st.series.sourceId) : '';

  const pageChanged = (position: number) => {
    if (position - 1 !== st.page) setOverlay(false); // RDR-03
    rc.setPage(position - 1);
  };

  const goTo = (position: number, animated = true) => {
    const clamped = Math.max(0, Math.min(items.length - 1, position));
    list.current?.scrollToIndex({ index: clamped, animated });
    pageChanged(clamped);
  };

  const step = async (dir: 1 | -1) => {
    if (!size) return;
    if (webtoon) {
      // RDR-04: scroll by 75 % of the viewport.
      list.current?.scrollToOffset({ offset: Math.max(0, scrollY.current + dir * size.height * 0.75), animated: true });
      return;
    }
    const position = st.page + 1;
    if (dir === 1 && position >= items.length - 1) return void rc.goChapter(1);
    if (dir === -1 && position <= 0) return void rc.goChapter(-1);
    goTo(position + dir);
  };

  const onTap = (e: GestureResponderEvent) => {
    if (!size) return;
    const action = tapAction(tapLayout, tapInvert, mode, e.nativeEvent.pageX, e.nativeEvent.pageY, size.width, size.height);
    if (action === 'menu') setOverlay((o) => !o);
    else void step(action === 'next' ? 1 : -1);
  };

  const onPagedScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!size) return;
    const { x, y } = e.nativeEvent.contentOffset;
    pageChanged(Math.round(horizontal ? x / size.width : y / size.height));
  };

  // Webtoon: the first visible page is current; once the next-chapter transition
  // is visible, the bottom of the last page is on screen and it counts as read (RDR-12).
  const viewableRef = useRef<(position: number) => void>(() => {});
  useLayoutEffect(() => {
    viewableRef.current = (position) => {
      if (webtoon) pageChanged(Math.max(1, position));
    };
  });
  // FlatList requires a stable callback; it forwards to the latest handler.
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: Viewable[] }) => {
    const idx = viewableItems.map((v) => v.index ?? 0).sort((a, b) => a - b);
    if (!idx.length) return;
    const last = idx[idx.length - 1]!;
    const lastItem = viewableItems.find((v) => v.index === last)?.item;
    viewableRef.current(lastItem?.kind === 'next' ? last - 1 : idx[0]!);
  });

  const bg = BACKGROUNDS[background];
  const total = st.pages.length;

  const body = () => {
    if (!size || !st.chapter) {
      return st.load.status === 'error' ? null : <Text style={{ color: '#aaa', textAlign: 'center', marginTop: spacing.xl * 3 }}>{t('reader.loading')}</Text>;
    }
    if (st.load.status === 'loading' || st.load.status === 'idle') {
      return <Text testID="reader-loading" style={{ color: '#aaa', textAlign: 'center', marginTop: spacing.xl * 3 }}>{t('reader.loading')}</Text>;
    }
    if (st.load.status === 'error') return null;
    const pad = webtoon ? Math.round((size.width * sidePadding) / 100) : 0;
    const pageW = size.width - pad * 2;
    return (
      <FlatList
        ref={list}
        key={`${st.generation}-${mode}`}
        testID="reader-pager"
        data={items}
        horizontal={horizontal}
        inverted={rtl}
        pagingEnabled={!webtoon}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        initialScrollIndex={st.initialPage + 1}
        getItemLayout={webtoon ? undefined : (_d, index) => ({ length: horizontal ? size.width : size.height, offset: (horizontal ? size.width : size.height) * index, index })}
        onScrollToIndexFailed={(info) => setTimeout(() => list.current?.scrollToIndex({ index: info.index, animated: false }), 50)}
        onMomentumScrollEnd={webtoon ? undefined : onPagedScrollEnd}
        onScrollBeginDrag={() => setOverlay(false)}
        onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={32}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 1 }}
        windowSize={5}
        initialNumToRender={3}
        maxToRenderPerBatch={3}
        keyExtractor={(it, i) => (it.kind === 'page' ? `p${it.page.index}` : `${it.kind}${i}`)}
        ItemSeparatorComponent={mode === 'webtoon_gaps' ? () => <View style={{ height: 16 }} /> : undefined}
        renderItem={({ item }) => (
          <Pressable onPress={onTap} accessible={false} style={{ paddingHorizontal: pad }}>
            {item.kind === 'page' ? (
              <PageView
                page={item.page}
                load={load}
                width={pageW}
                height={size.height}
                webtoon={webtoon}
                scaleType={scaleType}
                sourceName={sourceName}
                pageNumber={item.page.index + 1}
                onOpenWebView={item.page.kind === 'remote' && item.page.info.pageUrl ? () => navigation.navigate('WebView', { url: item.page.kind === 'remote' ? item.page.info.pageUrl! : '' }) : undefined}
              />
            ) : (
              <TransitionView
                dir={item.kind === 'next' ? 1 : -1}
                from={st.chapter!}
                to={item.kind === 'next' ? st.next : st.prev}
                width={pageW}
                height={webtoon ? size.height * 0.6 : size.height}
                nextError={item.kind === 'next' && st.nextLoad.status === 'error' ? st.nextLoad.error : null}
                onRetry={() => rc.retryNext()}
                onGo={() => void rc.goChapter(item.kind === 'next' ? 1 : -1)}
              />
            )}
          </Pressable>
        )}
      />
    );
  };

  return (
    <View testID="reader" style={{ flex: 1, backgroundColor: bg }} onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      <StatusBar hidden={fullscreen && !overlay} />
      {body()}
      {st.load.status === 'error' ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl }}>
          <EmptyState title={describeError(t, st.load.error, sourceName).message} />
          <Button testID="reader-retry" label={t('common.retry')} onPress={() => rc.retry()} />
          <Button kind="secondary" label={t('reader.back')} onPress={() => navigation.goBack()} />
        </View>
      ) : null}
      {zonesVisible && size && st.load.status === 'ready' ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          {tapGrid(tapLayout, tapInvert, mode).map((row, r) => (
            <View key={r} style={{ flex: 1, flexDirection: 'row' }}>
              {row.map((a, c) => (
                <View key={c} style={{ flex: 1, backgroundColor: ZONE_COLORS[a], alignItems: 'center', justifyContent: 'center' }}>
                  {a !== 'menu' ? <Text style={{ color: '#fff' }}>{t(`reader.zone.${a}`)}</Text> : null}
                </View>
              ))}
            </View>
          ))}
        </View>
      ) : null}
      {showPageNumber && !overlay && total > 0 && st.page >= 0 && st.page < total ? (
        <View pointerEvents="none" style={{ position: 'absolute', bottom: spacing.sm, left: 0, right: 0, alignItems: 'center' }}>
          <Text testID="page-number" variant="caption" style={{ color: '#fff', backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: spacing.sm, borderRadius: 8 }}>
            {t('reader.pageOf', { page: st.page + 1, total })}
          </Text>
        </View>
      ) : null}
      {overlay && st.chapter && st.series ? (
        <ReaderOverlay
          title={st.series.title}
          chapterName={st.chapter.name}
          bookmarked={st.chapter.bookmark}
          incognito={incognito}
          page={st.page}
          total={Math.max(1, total)}
          rtl={rtl}
          hasPrev={!!st.prev}
          hasNext={!!st.next}
          onBack={() => navigation.goBack()}
          onBookmark={() => rc.setBookmark(!st.chapter!.bookmark)}
          onSettings={() => setSheet(true)}
          onSeek={(i) => goTo(i + 1, false)}
          onPrevChapter={() => void rc.goChapter(-1)}
          onNextChapter={() => void rc.goChapter(1)}
        />
      ) : null}
      <ReaderSettingsSheet
        visible={sheet}
        onClose={() => setSheet(false)}
        mode={mode}
        overridden={st.series?.readerMode != null}
        onMode={(m) => rc.setMode(m)}
      />
    </View>
  );
}

import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Alert, AppState, FlatList, StatusBar, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import {
  autoBackground,
  brightnessOverlay,
  colorFilterOverlay,
  displayItems,
  itemOfPage,
  pageFilters,
  volumeAction,
  type Half,
} from '../../../domain/reader/display';
import { tapAction, tapGrid, type TapAction } from '../../../domain/reader/layout';
import type { ReaderPage } from '../../../domain/reader/pages';
import type { PageState, TranslateJob } from '../../../domain/translate/TranslationService';
import { isWebtoon } from '../../../domain/reader/rules';
import { Button, EmptyState, Text } from '../../../ui/components';
import { spacing } from '../../../ui/theme/tokens';
import { describeError } from '../../shared/errors';
import type { RootScreenProps } from '../../shared/navigation';
import { useServices, useSetting } from '../../shared/services';
import { PageView } from '../components/PageView';
import { StitchedPages } from '../components/StitchedPages';
import { ReaderOverlay, type PageLoadState } from '../components/ReaderOverlay';
import { ReaderSettingsSheet } from '../components/ReaderSettingsSheet';
import { TransitionView } from '../components/TransitionView';
import { ZoomableView, type EdgeDir } from '../components/ZoomableView';
import { TranslationContext, type ReaderTranslation } from '../components/TranslationLayer';
import { createReaderController } from '../controller';

type Item =
  | { kind: 'prev' }
  | { kind: 'next' }
  /** RDR-15: past a transition, the start of the next chapter (dir 1) or the end of the previous one (-1); settling here switches chapters. */
  | { kind: 'edge'; dir: 1 | -1 }
  | { kind: 'page'; page: ReaderPage; half?: Half; /** RDR-21 stitched group end. */ last?: number };
type Viewable = { index?: number | null; item: Item };

const NO_TRANSLATION: PageState = { status: 'none' };
const BACKGROUNDS = { black: '#000', gray: '#808080', white: '#fff', auto: '#000' } as const;
const ZONE_COLORS: Record<TapAction, string> = { prev: 'rgba(52,152,219,0.45)', next: 'rgba(46,204,113,0.45)', menu: 'rgba(0,0,0,0)' };

/** The reader (docs/spec/05-features/reader.md). Opened with (mangaId, chapterId), RDR-18. */
export function ReaderScreen({ route, navigation }: RootScreenProps<'Reader'>) {
  const { t } = useTranslation();
  const services = useServices();
  const tools = services.reader.tools ?? null;
  const device = services.device;
  const [rc] = useState(() => createReaderController(services));
  const st = useSyncExternalStore(rc.subscribe, rc.getState);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [overlay, setOverlay] = useState(false);
  const [sheet, setSheet] = useState(false);
  // RDR-05: which page is zoomed (the pager stops scrolling for it); leaving it unzooms it.
  // Tagged with the chapter generation, so a new chapter starts unzoomed.
  const [zoomState, setZoomState] = useState<{ gen: number; key: string } | null>(null);
  const [unzoomTick, setUnzoomTick] = useState(0);
  const zoomedKey = zoomState && zoomState.gen === st.generation ? zoomState.key : null;
  const zoomed = zoomedKey !== null;
  const [tapLayout] = useSetting('reader.tapLayout');
  const [tapInvert] = useSetting('reader.tapInvert');
  const [showZones] = useSetting('reader.showTapZonesOnOpen');
  const [zonesVisible, setZonesVisible] = useState(showZones);
  const insets = useSafeAreaInsets();
  const [showPageNumber] = useSetting('reader.showPageNumber');
  const [background] = useSetting('reader.background');
  const [scaleType] = useSetting('reader.scaleType');
  const [fullscreen] = useSetting('reader.fullscreen');
  const [keepOn] = useSetting('reader.keepScreenOn');
  const [incognito] = useSetting('reader.incognito');
  const [sidePadding] = useSetting('reader.webtoonSidePadding');
  const [cropBorders] = useSetting('reader.cropBorders');
  const [dualSplit] = useSetting('reader.dualPageSplit');
  const [orientation] = useSetting('reader.orientation');
  const [volumeKeys] = useSetting('reader.volumeKeys');
  const [volumeInvert] = useSetting('reader.volumeKeysInvert');
  const [grayscale] = useSetting('reader.grayscale');
  const [invert] = useSetting('reader.invert');
  const [brightness] = useSetting('reader.brightness');
  const [colorFilter] = useSetting('reader.colorFilter');
  const [zoomStart] = useSetting('reader.zoomStart');
  // Natural page sizes (dual-page split) and edge colours (automatic background), per page index.
  const [sizes, setSizes] = useState<{ gen: number; map: Map<number, { w: number; h: number }> }>({ gen: -1, map: new Map() });
  const [edges, setEdges] = useState<{ gen: number; map: Map<number, string> }>({ gen: -1, map: new Map() });
  const list = useRef<FlatList<Item>>(null);
  const scrollY = useRef(0);
  // RDR-15: chapter switches from swiping happen only after the user scrolled (not while the list settles), once each.
  const userScrolled = useRef(false);
  const switching = useRef(false);
  useEffect(() => {
    userScrolled.current = false;
  }, [st.generation]);

  const { mangaId, chapterId } = route.params ?? {};

  // TRN: AI translation, on per series.
  const translation = services.translation;
  const trService = translation?.feature.service;
  const [trOn, setTrOn] = useState(() => (translation && mangaId !== undefined ? translation.feature.enabled(mangaId) : false));
  const trJob = useMemo<TranslateJob | null>(() => {
    if (!translation || !st.series || !st.chapter || st.load.status !== 'ready') return null;
    const pages = st.pages;
    return {
      series: { id: st.series.id, title: st.series.title, description: st.series.description ?? null },
      chapter: { id: st.chapter.id, name: st.chapter.name },
      pageCount: pages.length,
      pageBytes: async (index) => {
        const p = pages[index];
        return p ? translation.readPageBytes(await rc.image(p)) : null;
      },
    };
  }, [translation, st.series, st.chapter, st.load.status, st.pages, rc]);
  useEffect(() => {
    if (trOn && trJob && trService) trService.request(trJob, Math.max(0, Math.min(st.page, trJob.pageCount - 1)));
  }, [trOn, trJob, trService, st.page]);
  useEffect(() => () => trService?.cancel(), [trService]);
  const trCtx = useMemo<ReaderTranslation | null>(
    () =>
      trService && st.chapter
        ? { chapterId: st.chapter.id, visible: trOn, state: (c, i) => trService.state(c, i), subscribe: trService.subscribe }
        : null,
    [trService, st.chapter, trOn],
  );
  const trSubscribe = useCallback((l: () => void) => (trService ? trService.subscribe(l) : () => undefined), [trService]);
  const trPage = useSyncExternalStore(trSubscribe, () =>
    trService && st.chapter && trOn ? trService.state(st.chapter.id, Math.max(0, st.page)) : NO_TRANSLATION,
  );
  const trProblem = useSyncExternalStore(trSubscribe, () => (trOn ? (trService?.problem() ?? null) : null));
  const toggleTranslate = () => {
    if (!translation || mangaId === undefined) return;
    const on = !trOn;
    if (on && !translation.feature.hasKey(services.settings.get('translate.provider'))) {
      Alert.alert(t('translate.reader.noKeyTitle'), t('translate.error.no_key'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('translate.reader.openSettings'), onPress: () => navigation.navigate('SettingsSection', { section: 'translate' }) },
      ]);
      return;
    }
    translation.feature.setEnabled(mangaId, on);
    setTrOn(on);
  };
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

  // reader.orientation, released when leaving the reader.
  useEffect(() => {
    if (!device) return;
    let release: (() => void) | null = null;
    let live = true;
    void device.lockOrientation(orientation).then((r) => (live ? (release = r) : r()));
    return () => {
      live = false;
      release?.();
    };
  }, [device, orientation]);

  // reader.fullscreen hides the status and navigation bars (Mihon-style); the menu brings them back.
  const barsHidden = fullscreen && !overlay;
  useEffect(() => {
    device?.setSystemBarsHidden(barsHidden);
  }, [device, barsHidden]);
  useEffect(() => () => device?.setSystemBarsHidden(false), [device]);
  // Without fullscreen the pages sit between the system bars instead of under them.
  const zero = { top: 0, bottom: 0, left: 0, right: 0 };
  const bars = fullscreen ? zero : insets;

  const mode = st.mode;
  const webtoon = isWebtoon(mode);
  const horizontal = mode === 'paged_ltr' || mode === 'paged_rtl';
  const rtl = mode === 'paged_rtl';
  // RDR-21: per series.
  const stitchSetting = st.series?.stitchPages ?? 0;
  const stitchOffset = st.series?.stitchOffset ?? 0;
  const stitch = stitchSetting >= 2 ? stitchSetting : 0;
  const split = dualSplit === 'auto' && !webtoon && !stitch;
  const pageSizes = sizes.gen === st.generation ? sizes.map : null;
  const items = useMemo<Item[]>(() => {
    const display = displayItems(st.pages.length, pageSizes ?? new Map(), split, rtl, stitch, stitchOffset);
    return [
      ...(st.prev ? [{ kind: 'edge' as const, dir: -1 as const }] : []),
      { kind: 'prev' },
      ...display.map((d) => ({ kind: 'page' as const, page: st.pages[d.page]!, ...(d.half ? { half: d.half } : {}), ...(d.last !== undefined ? { last: d.last } : {}) })),
      { kind: 'next' },
      ...(st.next ? [{ kind: 'edge' as const, dir: 1 as const }] : []),
    ];
  }, [st.pages, pageSizes, split, rtl, stitch, stitchOffset, st.prev, st.next]);
  const pageItems = useMemo(() => items.filter((i): i is Extract<Item, { kind: 'page' }> => i.kind === 'page'), [items]);
  // Items before the first page: the previous chapter's edge (if any) and its transition.
  const lead = items.findIndex((i) => i.kind === 'page');
  const prevAt = items.findIndex((i) => i.kind === 'prev');
  const nextAt = items.findIndex((i) => i.kind === 'next');
  const positionOfPage = useCallback(
    (page: number) => lead + itemOfPage(pageItems.map((i) => ({ page: i.page.index, ...(i.last !== undefined ? { last: i.last } : {}) })), page),
    [pageItems, lead],
  );
  const pageOfPosition = (position: number) => {
    const it = items[position];
    if (!it) return st.page;
    // A stitched page counts as read up to its last slice (RDR-21).
    if (it.kind === 'page') return it.last ?? it.page.index;
    if (it.kind === 'edge') return st.page;
    return it.kind === 'prev' ? -1 : st.pages.length;
  };
  const load = useCallback((p: ReaderPage) => rc.image(p), [rc]);
  const sourceName = st.series ? (services.sources.info(st.series.sourceId)?.name ?? st.series.sourceId) : '';

  // The pager position (items include transitions and split halves).
  const posRef = useRef(-1);
  // Seeking with the page bar keeps the menu open (the list scrolls after the seek, too).
  const seekingUntil = useRef(0);
  /** RDR-15: the user moved onto the page past a transition: open that chapter. */
  const crossTo = (dir: 1 | -1) => {
    if (switching.current) return;
    switching.current = true;
    void rc.goChapter(dir).finally(() => (switching.current = false));
  };

  const pageChanged = (position: number) => {
    const it = items[position];
    if (it?.kind === 'edge') {
      if (userScrolled.current) crossTo(it.dir);
      return;
    }
    // Turning the page by tap, key or edge drag leaves a zoomed page behind: zoom it out, so the pager scrolls again.
    if (position !== posRef.current && zoomedKey !== null) {
      setZoomState(null);
      setUnzoomTick((n) => n + 1);
    }
    posRef.current = position;
    const page = pageOfPosition(position);
    if (page !== st.page && Date.now() > seekingUntil.current) setOverlay(false); // RDR-03
    rc.setPage(page);
  };

  const goTo = (position: number, animated = true) => {
    const clamped = Math.max(0, Math.min(items.length - 1, position));
    list.current?.scrollToIndex({ index: clamped, animated });
    pageChanged(clamped);
  };

  // After a spread is split, keep the current page in view.
  const itemCount = items.length;
  useEffect(() => {
    if (!split || webtoon || st.page < 0) return;
    list.current?.scrollToIndex({ index: positionOfPage(st.page), animated: false });
    // Only when the number of items changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemCount]);

  const currentPosition = () => {
    const known = posRef.current;
    if (known >= 0 && known < items.length && pageOfPosition(known) === st.page) return known;
    if (st.page < 0) return prevAt;
    if (st.page >= st.pages.length) return nextAt;
    return positionOfPage(st.page);
  };

  const step = (dir: 1 | -1) => {
    if (!size) return;
    if (webtoon) {
      // RDR-04: scroll by 75 % of the viewport.
      list.current?.scrollToOffset({ offset: Math.max(0, scrollY.current + dir * size.height * 0.75), animated: true });
      return;
    }
    const position = currentPosition();
    // On a transition, a tap or key in its direction opens that chapter.
    if (dir === 1 && position >= nextAt) return void rc.goChapter(1);
    if (dir === -1 && position <= prevAt) return void rc.goChapter(-1);
    goTo(position + dir);
  };

  const onTap = (x: number, y: number) => {
    if (!size) return;
    const action = tapAction(tapLayout, tapInvert, mode, x, y, size.width, size.height);
    if (action === 'menu') setOverlay((o) => !o);
    else step(action === 'next' ? 1 : -1);
  };

  // RDR-05: dragging past the edge of a zoomed page turns the page.
  const onEdge = (d: EdgeDir) => {
    if (horizontal) {
      const forward = d === 'left' ? !rtl : rtl;
      step(forward ? 1 : -1);
    } else if (mode === 'paged_vertical') {
      if (d === 'up') step(1);
      if (d === 'down') step(-1);
    }
  };

  // Volume keys: only while the overlay is hidden (reader spec, Volume keys).
  const stepRef = useRef(step);
  useLayoutEffect(() => {
    stepRef.current = step;
  });
  useEffect(() => {
    if (!device || !volumeKeys || overlay || sheet) return;
    return device.captureVolumeKeys((key) => stepRef.current(volumeAction(key, volumeInvert) === 'next' ? 1 : -1));
  }, [device, volumeKeys, volumeInvert, overlay, sheet]);

  const onPagedScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!size) return;
    userScrolled.current = true;
    const { x, y } = e.nativeEvent.contentOffset;
    pageChanged(Math.round(horizontal ? x / size.width : y / size.height));
  };

  // Webtoon: the first visible page is current; once the next-chapter transition
  // is visible, the bottom of the last page is on screen and it counts as read (RDR-12).
  const viewableRef = useRef<(position: number) => void>(() => {});
  useLayoutEffect(() => {
    viewableRef.current = (position) => {
      if (!webtoon) return;
      const it = items[position];
      // The previous-chapter transition above page 1 doesn't move the page back (only its edge switches chapters).
      pageChanged(it?.kind === 'prev' ? lead : position);
    };
  });
  // FlatList requires a stable callback; it forwards to the latest handler.
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: Viewable[] }) => {
    const idx = viewableItems.map((v) => v.index ?? 0).sort((a, b) => a - b);
    if (!idx.length) return;
    const first = idx[0]!;
    const last = idx[idx.length - 1]!;
    const firstItem = viewableItems.find((v) => v.index === first)?.item;
    const lastItem = viewableItems.find((v) => v.index === last)?.item;
    // RDR-15: the next chapter's start reached the top (the transition scrolled away), or going back the
    // previous chapter's end is all that is left on screen: switch.
    if (firstItem?.kind === 'edge' && firstItem.dir === 1) return viewableRef.current(first);
    if (lastItem?.kind === 'edge' && lastItem.dir === -1) return viewableRef.current(last);
    const end = lastItem?.kind === 'edge' ? last - 1 : last;
    const endItem = viewableItems.find((v) => v.index === end)?.item;
    viewableRef.current(endItem?.kind === 'next' ? end - 1 : firstItem?.kind === 'edge' ? first + 1 : first);
  });

  const gen = st.generation;
  const onSize = useCallback(
    (index: number, w: number, h: number) =>
      setSizes((s) => {
        const base = s.gen === gen ? s.map : new Map<number, { w: number; h: number }>();
        const old = base.get(index);
        if (old && old.w === w && old.h === h) return s;
        const map = new Map(base);
        map.set(index, { w, h });
        return { gen, map };
      }),
    [gen],
  );
  const onAnalysis = useCallback(
    (index: number, a: { background: string }) =>
      setEdges((s) => {
        const base = s.gen === gen ? s.map : new Map<number, string>();
        if (base.get(index) === a.background) return s;
        const map = new Map(base);
        map.set(index, a.background);
        return { gen, map };
      }),
    [gen],
  );
  // Stable per-page callbacks, so PageView effects do not re-run on every render.
  const sizeCbs = useRef(new Map<string, (w: number, h: number) => void>());
  const analysisCbs = useRef(new Map<string, (a: { background: string }) => void>());
  const sizeCb = (key: string, index: number) => {
    let f = sizeCbs.current.get(key);
    if (!f) sizeCbs.current.set(key, (f = (w: number, h: number) => onSize(index, w, h)));
    return f;
  };
  const analysisCb = (key: string, index: number) => {
    let f = analysisCbs.current.get(key);
    if (!f) analysisCbs.current.set(key, (f = (a: { background: string }) => onAnalysis(index, a)));
    return f;
  };
  useEffect(() => {
    sizeCbs.current.clear();
    analysisCbs.current.clear();
  }, [gen, onSize, onAnalysis]);

  const pageEdge = edges.gen === st.generation ? edges.map.get(st.page) : undefined;
  const bg = background === 'auto' ? autoBackground(pageEdge ?? null) : BACKGROUNDS[background];
  const total = st.pages.length;
  // RDR-21: page numbers count stitched pages (with 2, pages 1–2 are page 1).
  const shownTotal = stitch ? pageItems.length : total;
  const shownPage = (page: number) => (stitch && page >= 0 ? positionOfPage(Math.min(page, total - 1)) - lead : page);
  // The page bar's load state per shown page (a stitched page is loaded when all its slices are).
  const shownGroups = useMemo(
    () =>
      stitch
        ? items.flatMap((it) => (it.kind === 'page' ? [st.pages.slice(it.page.index, (it.last ?? it.page.index) + 1)] : []))
        : st.pages.map((p) => [p]),
    [items, st.pages, stitch],
  );
  const loadState = useMemo<PageLoadState>(
    () => ({
      get: (i) => {
        const group = shownGroups[i];
        return group?.length ? Math.min(...group.map((p) => rc.progress.get(p) ?? 0)) : 0;
      },
      subscribe: rc.progress.subscribe,
    }),
    [shownGroups, rc],
  );
  const pageOfShown = (i: number) => {
    const it = pageItems[i];
    return stitch && it ? it.page.index : i;
  };
  const filters = pageFilters(grayscale, invert);
  const dim = brightnessOverlay(brightness);
  const tint = colorFilterOverlay(colorFilter);

  const share = async () => {
    const page = st.pages[st.page];
    if (!page || !tools || !st.chapter) return;
    const ok = await rc.image(page).then((img) => tools.share(img, `${st.chapter!.name} – ${st.page + 1}`), () => false);
    if (!ok) Alert.alert(t('reader.shareFailed'));
  };

  const renderPage = (item: Extract<Item, { kind: 'page' }>, pageW: number) => {
    if (item.last !== undefined) {
      return (
        <StitchedPages
          pages={st.pages.slice(item.page.index, item.last + 1)}
          load={load}
          progress={rc.progress}
          width={pageW}
          height={size!.height}
          webtoon={webtoon}
          scaleType={scaleType}
          sourceName={sourceName}
          onOpenWebView={(p) => p.kind === 'remote' && p.info.pageUrl && navigation.navigate('WebView', { url: p.info.pageUrl })}
        />
      );
    }
    const key = `${item.page.index}${item.half ?? ''}`;
    return (
      <PageView
        page={item.page}
        load={load}
        progress={rc.progress}
        width={pageW}
        height={size!.height}
        webtoon={webtoon}
        scaleType={scaleType}
        sourceName={sourceName}
        pageNumber={item.page.index + 1}
        {...(item.half ? { half: item.half } : {})}
        cropBorders={cropBorders}
        wantAnalysis={background === 'auto'}
        tools={tools}
        zoomStart={zoomStart}
        rtl={rtl}
        knownSize={pageSizes?.get(item.page.index)}
        onSize={sizeCb(key, item.page.index)}
        onAnalysis={analysisCb(key, item.page.index)}
        onOpenWebView={item.page.kind === 'remote' && item.page.info.pageUrl ? () => navigation.navigate('WebView', { url: item.page.kind === 'remote' ? item.page.info.pageUrl! : '' }) : undefined}
      />
    );
  };

  // RDR-15: what lies past a transition: the next chapter's first page or the previous chapter's last,
  // so settling there and switching chapters shows the same picture.
  const renderEdge = (dir: 1 | -1, pageW: number) => {
    const target = dir === 1 ? st.next : st.prev;
    const pages = dir === 1 ? st.nextPages : st.prevPages;
    const page = pages ? (dir === 1 ? pages[0] : pages[pages.length - 1]) : undefined;
    if (!target || !page) return <ChapterLoading testID={`edge-loading-${dir}`} label={t('reader.loading')} />;
    // Translations are per chapter: the neighbour's page shows without them.
    return (
      <TranslationContext.Provider value={null}>
        <PageView
          page={page}
          load={(p) => rc.image(p, target.id)}
        progress={rc.progress}
        width={pageW}
        height={size!.height}
        webtoon={webtoon}
        scaleType={scaleType}
        sourceName={sourceName}
        pageNumber={page.index + 1}
          testIDPrefix={`edge${dir}`}
        />
      </TranslationContext.Provider>
    );
  };

  const body = () => {
    if (!size || !st.chapter) {
      return st.load.status === 'error' ? null : <ChapterLoading label={t('reader.loading')} />;
    }
    if (st.load.status === 'loading' || st.load.status === 'idle') {
      return <ChapterLoading testID="reader-loading" label={t('reader.loading')} />;
    }
    if (st.load.status === 'error') return null;
    const pad = webtoon ? Math.round((size.width * sidePadding) / 100) : 0;
    const pageW = size.width - pad * 2;
    const initial = st.initialPage < 0 ? 0 : positionOfPage(st.initialPage);
    const pager = (
      <FlatList
        ref={list}
        key={`${st.generation}-${mode}`}
        testID="reader-pager"
        data={items}
        horizontal={horizontal}
        inverted={rtl}
        pagingEnabled={!webtoon}
        scrollEnabled={webtoon || !zoomed}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        initialScrollIndex={initial}
        getItemLayout={webtoon ? undefined : (_d, index) => ({ length: horizontal ? size.width : size.height, offset: (horizontal ? size.width : size.height) * index, index })}
        onScrollToIndexFailed={(info) => setTimeout(() => list.current?.scrollToIndex({ index: info.index, animated: false }), 50)}
        onMomentumScrollEnd={webtoon ? undefined : onPagedScrollEnd}
        onScrollBeginDrag={() => {
          userScrolled.current = true;
          setOverlay(false);
        }}
        onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={32}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 1 }}
        windowSize={5}
        initialNumToRender={3}
        maxToRenderPerBatch={3}
        keyExtractor={(it, i) =>
          it.kind === 'page' ? `p${it.page.index}${it.half ?? ''}${it.last !== undefined ? `-${it.last}` : ''}` : it.kind === 'edge' ? `edge${it.dir}` : `${it.kind}${i}`
        }
        ItemSeparatorComponent={mode === 'webtoon_gaps' ? () => <View style={{ height: 16 }} /> : undefined}
        // RDR-15: room past each end, so a neighbour's page shorter than the screen can still scroll
        // up to the top (or fill the screen going back), which is what switches chapters.
        ListHeaderComponent={webtoon && st.prev ? <View testID="webtoon-start-space" style={{ height: size.height }} /> : undefined}
        ListFooterComponent={webtoon && st.next ? <View testID="webtoon-end-space" style={{ height: size.height }} /> : undefined}
        renderItem={({ item }) => {
          if (item.kind === 'page') {
            if (webtoon) return <View style={{ paddingHorizontal: pad }}>{renderPage(item, pageW)}</View>;
            const zoomKey = `${item.page.index}${item.half ?? ''}${item.last !== undefined ? `-${item.last}` : ''}`;
            return (
              <ZoomableView
                key={`${st.generation}-${item.page.index}${item.half ?? ''}${item.last !== undefined ? `-${item.last}` : ''}`}
                testID={`page-zoom-${item.page.index + 1}${item.half ? `-${item.half}` : ''}`}
                width={size.width}
                height={size.height}
                onTap={onTap}
                onZoomChange={(z) => setZoomState((cur) => (z ? { gen: st.generation, key: zoomKey } : cur?.key === zoomKey ? null : cur))}
                resetSignal={unzoomTick}
                onEdge={onEdge}
                initialX={0}
              >
                {renderPage(item, pageW)}
              </ZoomableView>
            );
          }
          if (item.kind === 'edge') {
            const edge = renderEdge(item.dir, pageW);
            return webtoon ? <View style={{ paddingHorizontal: pad }}>{edge}</View> : <View style={{ width: size.width, height: size.height, justifyContent: 'center' }}>{edge}</View>;
          }
          const transition = (
            <TransitionView
              dir={item.kind === 'next' ? 1 : -1}
              from={st.chapter!}
              to={item.kind === 'next' ? st.next : st.prev}
              width={pageW}
              height={webtoon ? size.height * 0.6 : size.height}
              nextError={item.kind === 'next' && st.nextLoad.status === 'error' ? st.nextLoad.error : null}
              onRetry={() => rc.retryNext()}
            />
          );
          return webtoon ? (
            <View style={{ paddingHorizontal: pad }}>{transition}</View>
          ) : (
            <ZoomableView key={item.kind} testID={`page-zoom-${item.kind}`} width={size.width} height={size.height} onTap={onTap}>
              {transition}
            </ZoomableView>
          );
        }}
      />
    );
    // Webtoon: the whole strip zooms; vertical scrolling stays with the list (RDR-05).
    return webtoon ? (
      <ZoomableView testID="webtoon-zoom" width={size.width} height={size.height} onTap={onTap} axis="x">
        {pager}
      </ZoomableView>
    ) : (
      pager
    );
  };

  return (
    <View
      testID="reader"
      style={{ flex: 1, backgroundColor: bg, paddingTop: bars.top, paddingBottom: bars.bottom, paddingLeft: bars.left, paddingRight: bars.right }}
      onLayout={(e) =>
        setSize({ width: e.nativeEvent.layout.width - bars.left - bars.right, height: e.nativeEvent.layout.height - bars.top - bars.bottom })
      }
    >
      <StatusBar hidden={fullscreen && !overlay} />
      <View testID="reader-content" style={{ flex: 1, ...(filters.length ? { filter: filters } : {}) }}>
        <TranslationContext.Provider value={trCtx}>{body()}</TranslationContext.Provider>
      </View>
      {trOn && (trProblem || trPage.status === 'working' || trPage.status === 'error') ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', top: (fullscreen ? insets.top : 0) + spacing.sm + (overlay ? 64 : 0), left: 0, right: 0, alignItems: 'center' }}>
          <View testID="translate-status" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 16, paddingHorizontal: spacing.md, paddingVertical: 6 }}>
            {trPage.status === 'working' && !trProblem ? <ActivityIndicator size="small" color="#fff" /> : null}
            <Text variant="caption" style={{ color: '#fff' }}>
              {trProblem
                ? t(`translate.error.${trProblem.reason}`)
                : trPage.status === 'working'
                  ? t('translate.reader.working')
                  : trPage.status === 'error'
                    ? t(`translate.error.${trPage.error.reason}`)
                    : ''}
            </Text>
            {trProblem ? (
              <Text testID="translate-open-settings" variant="caption" style={{ color: '#B4A8FF' }} onPress={() => navigation.navigate('SettingsSection', { section: 'translate' })}>
                {t('translate.reader.openSettings')}
              </Text>
            ) : trPage.status === 'error' && trJob ? (
              <Text testID="translate-retry" variant="caption" style={{ color: '#B4A8FF' }} onPress={() => trService?.retry(trJob, Math.max(0, st.page))}>
                {t('common.retry')}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
      {tint ? (
        <View testID="reader-color-filter" pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: tint.color, ...(tint.blend ? { mixBlendMode: tint.blend as 'multiply' } : {}) }} />
      ) : null}
      {dim ? (
        <View testID="reader-brightness" pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: dim.color, opacity: dim.opacity, ...(dim.blend ? { mixBlendMode: dim.blend } : {}) }} />
      ) : null}
      {st.load.status === 'error' ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl }}>
          <EmptyState icon="image-broken-variant" title={describeError(t, st.load.error, sourceName).message} />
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
        <View pointerEvents="none" style={{ position: 'absolute', bottom: spacing.sm + (fullscreen ? insets.bottom : 0), left: 0, right: 0, alignItems: 'center' }}>
          <Text testID="page-number" variant="caption" style={{ color: '#fff', backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: spacing.sm, borderRadius: 8 }}>
            {t('reader.pageOf', { page: shownPage(st.page) + 1, total: shownTotal })}
          </Text>
        </View>
      ) : null}
      {overlay && st.chapter && st.series ? (
        <ReaderOverlay
          title={st.series.title}
          chapterName={st.chapter.name}
          bookmarked={st.chapter.bookmark}
          incognito={incognito}
          page={shownPage(st.page)}
          total={Math.max(1, shownTotal)}
          rtl={rtl}
          hasPrev={!!st.prev}
          hasNext={!!st.next}
          onBack={() => navigation.goBack()}
          onBookmark={() => rc.setBookmark(!st.chapter!.bookmark)}
          {...(tools && st.page >= 0 && st.page < total ? { onShare: () => void share() } : {})}
          onSettings={() => setSheet(true)}
          {...(translation ? { translating: trOn, onTranslate: toggleTranslate } : {})}
          onSeek={(i) => {
            seekingUntil.current = Date.now() + 800;
            goTo(positionOfPage(pageOfShown(i)), false);
          }}
          loaded={loadState}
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
        stitch={{ pages: stitchSetting, offset: stitchOffset }}
        onStitch={(v) => rc.setStitch(v)}
      />
    </View>
  );
}

/** Centred spinner and caption while a chapter's page list loads. */
function ChapterLoading({ label, testID }: { label: string; testID?: string }) {
  return (
    <View testID={testID} accessibilityRole="progressbar" accessibilityLabel={label} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg }}>
      <ActivityIndicator color="#B4A8FF" size={44} />
      <Text variant="caption" style={{ color: '#9A9A9A' }}>
        {label}
      </Text>
    </View>
  );
}

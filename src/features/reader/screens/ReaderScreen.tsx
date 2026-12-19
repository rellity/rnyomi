import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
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
import type { PageImage, ReaderPage } from '../../../domain/reader/pages';
import type { Chapter } from '../../../domain/library/types';
import { isWebtoon } from '../../../domain/reader/rules';
import { emptyStrip, extendStrip, type Strip } from '../../../domain/reader/strip';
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
import { createReaderController } from '../controller';

type Item =
  | { kind: 'prev' }
  | { kind: 'next' }
  /**
   * RDR-15: past a transition, the start of the next chapter (dir 1) or the end of the previous one (-1); settling
   * here switches chapters. In webtoon it only stands in (loading) until the neighbour's pages are known.
   */
  | { kind: 'edge'; dir: 1 | -1 }
  | { kind: 'page'; page: ReaderPage; half?: Half; /** RDR-21 stitched group end. */ last?: number }
  /** RDR-15 webtoon: a page of another chapter in the strip, before (-1) or after (1) the current one. */
  | { kind: 'npage'; dir: 1 | -1; chapterId: number; pages: ReaderPage[]; page: ReaderPage; last?: number }
  /** RDR-15 webtoon: the transition between two other chapters in the strip. */
  | { kind: 'join'; from: Chapter; to: Chapter };
type PageLike = Extract<Item, { kind: 'page' | 'npage' }>;
type Viewable = { index?: number | null; item: Item };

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
  // Webtoon uses FlashList: it recycles page views instead of mounting new ones while scrolling.
  const webtoonList = useRef<FlashListRef<Item>>(null);
  const scrollY = useRef(0);
  // RDR-15: chapter switches from swiping happen only after the user scrolled (not while the list settles), once each.
  const userScrolled = useRef(false);
  const switching = useRef(false);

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
  // Page sizes and edge colours belong to a chapter (they carry over when the strip moves into the next one).
  const chapterTag = st.chapter?.id ?? -1;
  const pageSizes = sizes.gen === chapterTag ? sizes.map : null;
  // Paged views remount on every chapter change (landing on its page); the webtoon strip only when a chapter
  // is (re)loaded, not when reading carries into a neighbour (RDR-15).
  const listKey = `${webtoon ? `s${st.loadGeneration}` : st.generation}-${mode}`;
  // RDR-15 webtoon: the chapters in the strip (it grows while the list stays mounted; derived from the reader).
  const [strip, setStrip] = useState<Strip>(emptyStrip);
  const shownStrip =
    webtoon && st.chapter && st.load.status === 'ready'
      ? extendStrip(strip, listKey, { chapter: st.chapter, pages: st.pages, prev: st.prev, prevPages: st.prevPages, next: st.next, nextPages: st.nextPages })
      : strip;
  if (shownStrip !== strip) setStrip(shownStrip);
  const items = useMemo<Item[]>(() => {
    const display = displayItems(st.pages.length, pageSizes ?? new Map(), split, rtl, stitch, stitchOffset);
    const own: Item[] = [
      { kind: 'prev' },
      ...display.map((d) => ({ kind: 'page' as const, page: st.pages[d.page]!, ...(d.half ? { half: d.half } : {}), ...(d.last !== undefined ? { last: d.last } : {}) })),
      { kind: 'next' },
    ];
    const segments = shownStrip.list;
    const at = segments.findIndex((x) => x.chapter.id === st.chapter?.id);
    if (!webtoon || at < 0) {
      return [...(st.prev ? [{ kind: 'edge' as const, dir: -1 as const }] : []), ...own, ...(st.next ? [{ kind: 'edge' as const, dir: 1 as const }] : [])];
    }
    // The current chapter between its transitions, the others' pages around it, one transition between each two.
    return segments.flatMap((seg, j): Item[] => {
      if (j === at) return [...own, ...(j === segments.length - 1 && st.next ? [{ kind: 'edge' as const, dir: 1 as const }] : [])];
      const pages: Item[] = displayItems(seg.pages.length, new Map(), false, false, stitch, stitchOffset).map((d) => ({
        kind: 'npage' as const,
        dir: j < at ? -1 : 1,
        chapterId: seg.chapter.id,
        pages: seg.pages,
        page: seg.pages[d.page]!,
        ...(d.last !== undefined ? { last: d.last } : {}),
      }));
      const to = segments[j + 1];
      return to && j + 1 !== at ? [...pages, { kind: 'join', from: seg.chapter, to: to.chapter }] : pages;
    });
  }, [st.pages, st.chapter, pageSizes, split, rtl, stitch, stitchOffset, st.prev, st.next, shownStrip, webtoon]);
  const pageItems = useMemo(() => items.filter((i): i is Extract<Item, { kind: 'page' }> => i.kind === 'page'), [items]);
  // Items before the first page: the previous chapter's edge or, in webtoon, its pages, and the transition.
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
    if (it.kind === 'edge' || it.kind === 'npage' || it.kind === 'join') return st.page;
    return it.kind === 'prev' ? -1 : st.pages.length;
  };
  // One loader per chapter, kept when the strip moves into a neighbour (its pages don't reload).
  const [loadFor] = useState(() => {
    const m = new Map<number, (p: ReaderPage) => Promise<PageImage>>();
    return (chapterId: number) => {
      let f = m.get(chapterId);
      if (!f) m.set(chapterId, (f = (p: ReaderPage) => rc.image(p, chapterId)));
      return f;
    };
  });
  const load = loadFor(chapterTag);
  const sourceName = st.series ? (services.sources.info(st.series.sourceId)?.name ?? st.series.sourceId) : '';

  // The pager position (items include transitions and split halves).
  const posRef = useRef(-1);
  // Seeking with the page bar keeps the menu open (the list scrolls after the seek, too).
  const seekingUntil = useRef(0);
  /**
   * RDR-15: the user moved onto the page past a transition: open that chapter. Its pages are usually
   * loaded already, so it opens at once (on its first page, or its last going back); otherwise it loads.
   */
  const crossTo = (dir: 1 | -1) => {
    if (switching.current) return;
    if (rc.adopt(dir)) return;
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

  const scrollToIndex = (index: number, animated: boolean) => {
    if (webtoon) void webtoonList.current?.scrollToIndex({ index, animated });
    else list.current?.scrollToIndex({ index, animated });
  };

  const goTo = (position: number, animated = true) => {
    const clamped = Math.max(0, Math.min(items.length - 1, position));
    scrollToIndex(clamped, animated);
    pageChanged(clamped);
  };

  // After a spread is split, keep the current page in view.
  const itemCount = items.length;
  useEffect(() => {
    if (!split || webtoon || st.page < 0) return;
    scrollToIndex(positionOfPage(st.page), false);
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
      webtoonList.current?.scrollToOffset({ offset: Math.max(0, scrollY.current + dir * size.height * 0.75), animated: true });
      return;
    }
    const position = currentPosition();
    // On a transition, a tap or key in its direction opens that chapter.
    if (dir === 1 && position >= nextAt) return crossTo(1);
    if (dir === -1 && position <= prevAt) return crossTo(-1);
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
  const viewableRef = useRef<(viewable: Viewable[]) => void>(() => {});
  useLayoutEffect(() => {
    viewableRef.current = (viewable) => {
      if (!webtoon) return;
      const shown = viewable.filter((v) => v.index != null).sort((a, b) => a.index! - b.index!);
      const first = shown[0];
      const last = shown[shown.length - 1];
      if (!first || !last) return;
      // RDR-15: the chapters are one strip; the chapter whose page is at the top of the screen is the one
      // being read. Scrolling into a neighbour makes it current where it is: nothing moves or reloads.
      if (first.item.kind === 'npage') {
        if (!userScrolled.current || switching.current) return;
        const { dir, chapterId } = first.item;
        // A fling past a whole chapter steps through it (the next update carries on from there).
        const adjacent = chapterId === (dir === 1 ? st.next?.id : st.prev?.id);
        rc.adopt(dir, adjacent ? (first.item.last ?? first.item.page.index) : undefined);
        return;
      }
      // Not loaded yet: the next chapter's start reached the top (the transition scrolled away), or going back
      // only the previous chapter's transition is left on screen: switch (it loads).
      if (first.item.kind === 'edge' && first.item.dir === 1) return pageChanged(first.index!);
      if (last.item.kind === 'prev' && st.prev && !st.prevPages) {
        if (userScrolled.current) crossTo(-1);
        return;
      }
      // This chapter's part of the screen (the list may not have caught up with the items yet).
      const own = shown.filter((v) => (v.item.kind === 'page' || v.item.kind === 'prev' || v.item.kind === 'next') && items[v.index!] === v.item);
      const top = own[0];
      const end = own[own.length - 1];
      if (!top || !end) return;
      if (end.item.kind === 'next') return pageChanged(end.index! - 1);
      // The previous-chapter transition above page 1 doesn't move the page back.
      pageChanged(top.item.kind === 'prev' ? lead : top.index!);
    };
  });
  // FlatList requires a stable callback; it forwards to the latest handler.
  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: Viewable[] }) => viewableRef.current(viewableItems));

  const gen = chapterTag;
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

  const pageEdge = edges.gen === chapterTag ? edges.map.get(st.page) : undefined;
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

  const renderPage = (item: PageLike, pageW: number) => {
    // RDR-15: the same element for a neighbour's page and, once that chapter is current, for its own page.
    const own = item.kind === 'page';
    const pages = own ? st.pages : item.pages;
    const pageLoad = own ? load : loadFor(item.chapterId);
    if (item.last !== undefined) {
      return (
        <StitchedPages
          // Its slice sizes belong to these pages (the webtoon list recycles views).
          key={`c${own ? st.chapter?.id : item.chapterId}-${item.page.index}-${item.last}`}
          pages={pages.slice(item.page.index, item.last + 1)}
          load={pageLoad}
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
    const half = own ? item.half : undefined;
    const key = `${item.page.index}${half ?? ''}`;
    return (
      <PageView
        page={item.page}
        load={pageLoad}
        progress={rc.progress}
        width={pageW}
        height={size!.height}
        webtoon={webtoon}
        scaleType={scaleType}
        sourceName={sourceName}
        pageNumber={item.page.index + 1}
        {...(half ? { half } : {})}
        {...(own ? {} : { testIDPrefix: `strip${item.dir}` })}
        cropBorders={cropBorders}
        wantAnalysis={background === 'auto'}
        tools={tools}
        zoomStart={zoomStart}
        rtl={rtl}
        knownSize={own ? pageSizes?.get(item.page.index) : undefined}
        onSize={own ? sizeCb(key, item.page.index) : undefined}
        onAnalysis={own ? analysisCb(key, item.page.index) : undefined}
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
    return (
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
    );
  };

  useEffect(() => {
    userScrolled.current = false;
  }, [listKey]);
  // Keys follow chapters, so a page keeps its element (and size) when its chapter becomes current.
  const currentId = st.chapter?.id;
  const itemKey = (it: Item) => {
    const pair = (dir: 1 | -1) => {
      const other = dir === 1 ? st.next?.id : st.prev?.id;
      return dir === 1 ? `t${currentId}-${other ?? 'end'}` : `t${other ?? 'start'}-${currentId}`;
    };
    if (it.kind === 'page' || it.kind === 'npage') {
      const half = it.kind === 'page' ? (it.half ?? '') : '';
      return `c${it.kind === 'page' ? currentId : it.chapterId}-p${it.page.index}${half}${it.last !== undefined ? `-${it.last}` : ''}`;
    }
    if (it.kind === 'edge') return `edge${it.dir}`;
    if (it.kind === 'join') return `t${it.from.id}-${it.to.id}`;
    return pair(it.kind === 'next' ? 1 : -1);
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
    const renderItem = ({ item }: { item: Item }) => {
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
      if (item.kind === 'npage') return <View style={{ paddingHorizontal: pad }}>{renderPage(item, pageW)}</View>;
      if (item.kind === 'join') {
        return (
          <View style={{ paddingHorizontal: pad }}>
            <TransitionView dir={1} from={item.from} to={item.to} width={pageW} height={size.height * 0.6} nextError={null} onRetry={() => {}} />
          </View>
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
    };
    const common = {
      testID: 'reader-pager',
      data: items,
      showsHorizontalScrollIndicator: false,
      showsVerticalScrollIndicator: false,
      initialScrollIndex: initial,
      onScrollBeginDrag: () => {
        userScrolled.current = true;
        setOverlay(false);
      },
      onViewableItemsChanged: onViewable,
      viewabilityConfig: { itemVisiblePercentThreshold: 1 },
      keyExtractor: itemKey,
      renderItem,
    };
    const pager = webtoon ? (
      <FlashList
        ref={webtoonList}
        key={listKey}
        {...common}
        // RDR-15: a neighbour's pages arriving above don't move what's on screen (FlashList keeps the
        // visible content in place by default); pages render a screen ahead.
        drawDistance={size.height}
        // A few spare views to recycle; more would only keep decoded images alive off screen.
        maxItemsInRecyclePool={4}
        getItemType={(it) => (it.kind === 'page' || it.kind === 'npage' ? (it.last !== undefined ? 'stitch' : 'page') : it.kind === 'edge' ? 'edge' : 'transition')}
        extraData={st}
        onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={32}
        ItemSeparatorComponent={mode === 'webtoon_gaps' ? () => <View style={{ height: 16 }} /> : undefined}
        // RDR-15: room past each end, so a neighbour's page shorter than the screen can still scroll
        // up to the top (or fill the screen going back), which is what switches chapters.
        ListHeaderComponent={st.prev ? <View testID="webtoon-start-space" style={{ height: size.height }} /> : undefined}
        ListFooterComponent={st.next ? <View testID="webtoon-end-space" style={{ height: size.height }} /> : undefined}
      />
    ) : (
      <FlatList
        ref={list}
        key={listKey}
        {...common}
        horizontal={horizontal}
        inverted={rtl}
        pagingEnabled
        scrollEnabled={!zoomed}
        getItemLayout={(_d, index) => ({ length: horizontal ? size.width : size.height, offset: (horizontal ? size.width : size.height) * index, index })}
        onScrollToIndexFailed={(info) => setTimeout(() => list.current?.scrollToIndex({ index: info.index, animated: false }), 50)}
        onMomentumScrollEnd={onPagedScrollEnd}
        windowSize={5}
        initialNumToRender={3}
        maxToRenderPerBatch={3}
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
        {body()}
      </View>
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

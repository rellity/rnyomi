import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Animated, Easing, Image, ScrollView, StyleSheet, View, type ImageURISource } from 'react-native';

import { croppedLayout, NO_CROP, needsSlicing, type Crop, type Half } from '../../../domain/reader/display';
import { tileRects } from '../../../domain/reader/layout';
import type { PageImage, PageProgress, PageTools, ReaderPage } from '../../../domain/reader/pages';
import { SourceError } from '../../../domain/sources/errors';
import { Button, Text } from '../../../ui/components';
import { spacing } from '../../../ui/theme/tokens';
import { describeError } from '../../shared/errors';
import { imageRect } from '../../../domain/translate/layout';
import { TranslationLayer, usePageTranslation } from './TranslationLayer';

export type ScaleType = 'fit_screen' | 'fit_width' | 'fit_height' | 'original' | 'smart_fit';

type Loaded = { key: string; status: 'loading' } | { key: string; status: 'ready'; image: PageImage } | { key: string; status: 'error'; error: SourceError };

const sourceOf = (img: PageImage): ImageURISource => ({
  uri: img.uri,
  ...(img.headers ? { headers: img.headers } : {}),
  ...(img.method ? { method: img.method } : {}),
  ...(img.body ? { body: img.body } : {}),
});

/** One page (RDR-09): loading, loaded or error with Retry. Failures stay local to the page. */
export function PageView({
  page,
  load,
  width,
  height,
  webtoon,
  scaleType,
  sourceName,
  onOpenWebView,
  pageNumber,
  testIDPrefix = 'page',
  half,
  cropBorders = false,
  wantAnalysis = false,
  tools = null,
  zoomStart = 'auto',
  rtl = false,
  knownSize,
  onSize,
  onAnalysis,
  progress,
}: {
  page: ReaderPage;
  load: (p: ReaderPage) => Promise<PageImage>;
  width: number;
  /** Viewport height (paged) — webtoon pages size themselves from the image ratio. */
  height: number;
  webtoon: boolean;
  scaleType: ScaleType;
  sourceName: string;
  onOpenWebView?: () => void;
  pageNumber: number;
  /** Prefix for test IDs (the previews past a transition, RDR-15). */
  testIDPrefix?: string;
  /** Dual-page split: show one half of a spread. */
  half?: Half;
  cropBorders?: boolean;
  /** Analyse even without crop (automatic background). */
  wantAnalysis?: boolean;
  tools?: PageTools | null;
  /** reader.zoomStart for pages wider than the screen (fit height). */
  zoomStart?: 'auto' | 'left' | 'right' | 'center';
  rtl?: boolean;
  /** Natural size already learned by another view of this page (split halves). */
  knownSize?: { w: number; h: number } | undefined;
  /** Natural size, once known (dual-page split). */
  onSize?: (w: number, h: number) => void;
  onAnalysis?: (a: { background: string }) => void;
  /** Download progress shared with preloads (Mihon pages report it natively). */
  progress?: PageProgress;
}) {
  const { t } = useTranslation();
  const subscribeProgress = progress?.subscribe ?? noSubscribe;
  const fetched = useSyncExternalStore(subscribeProgress, () => progress?.get(page) ?? null);
  // URL pages download inside the image view: its own progress, until it has drawn.
  const [shown, setShown] = useState<string | null>(null);
  const [viewProgress, setViewProgress] = useState<{ key: string; f: number } | null>(null);
  const key = page.kind === 'local' ? page.key : `${page.info.imageUrl ?? page.info.pageUrl}#${page.index}`;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Loaded>({ key, status: 'loading' });
  const [ratio, setRatio] = useState<number | null>(null);
  const [natural, setNatural] = useState<{ key: string; w: number; h: number } | null>(null);
  const [crop, setCrop] = useState<{ key: string; crop: Crop } | null>(null);
  const [slices, setSlices] = useState<{ key: string; list: { uri: string; width: number; height: number }[] } | null>(null);
  const current: Loaded = state.key === key ? state : { key, status: 'loading' };
  const size = natural?.key === key ? natural : knownSize ? { key, ...knownSize } : null;
  const pageCrop = cropBorders && crop?.key === key ? crop.crop : NO_CROP;
  const pageSlices = slices?.key === key ? slices.list : null;
  const readyImage = current.status === 'ready' ? current.image : null;
  // RDR-10: animated pages play as they are; cropping, background detection and slicing work on one frame.
  const animated = !!readyImage?.animated;

  // Crop borders / automatic background: analyse the loaded page natively.
  useEffect(() => {
    if (!readyImage || !tools || animated || (!cropBorders && !wantAnalysis)) return;
    let live = true;
    void tools.analyze(readyImage).then((a) => {
      if (!live || !a) return;
      setCrop({ key, crop: a.crop });
      setNatural({ key, w: a.width, h: a.height });
      onAnalysis?.(a);
    });
    return () => {
      live = false;
    };
  }, [readyImage, tools, animated, cropBorders, wantAnalysis, key, onAnalysis]);

  // ARC-04: very large pages are shown as region-decoded slices.
  const huge = size !== null && needsSlicing(size.w, size.h);
  useEffect(() => {
    if (!readyImage || !tools || !huge || animated || readyImage.tiles) return;
    let live = true;
    void tools.slices(readyImage).then((list) => live && list && list.length > 0 && setSlices({ key, list }));
    return () => {
      live = false;
    };
  }, [readyImage, tools, huge, animated, key]);

  const sizeW = size?.w ?? 0;
  const sizeH = size?.h ?? 0;
  useEffect(() => {
    if (sizeW && sizeH) onSize?.(sizeW, sizeH);
  }, [sizeW, sizeH, onSize]);

  useEffect(() => {
    let live = true;
    load(page).then(
      (image) => live && setState({ key, status: 'ready', image }),
      (error: SourceError) => live && setState({ key, status: 'error', error }),
    );
    return () => {
      live = false;
    };
  }, [load, page, key, attempt]);

  const boxH = webtoon ? (ratio ? width * ratio : height * 0.8) : height;
  const label = t('reader.pageLabel', { page: pageNumber });
  // TRN-04: the page's translation, drawn over the image where its text is.
  const tr = usePageTranslation(page.index);
  const layer = (rect: { left: number; top: number; width: number; height: number }) =>
    tr ? <TranslationLayer testID={`${testIDPrefix}-translation-${pageNumber}`} translation={tr} rect={rect} /> : null;

  if (current.status !== 'ready') {
    return (
      <View accessibilityLabel={label} style={{ width, height: webtoon ? height * 0.8 : height, alignItems: 'center', justifyContent: 'center', padding: spacing.lg }}>
        {current.status === 'loading' ? (
          <PageLoading testID={`${testIDPrefix}-loading-${pageNumber}`} pageNumber={pageNumber} progress={fetched} />
        ) : (
          <PageError error={current.error} sourceName={sourceName} onRetry={() => { setState({ key, status: 'loading' }); setAttempt((a) => a + 1); }} onOpenWebView={onOpenWebView} pageNumber={pageNumber} />
        )}
      </View>
    );
  }

  const img = current.image;
  const remote = /^https?:/i.test(img.uri);
  const onProgress = (e: { nativeEvent: { loaded: number; total: number } }) => {
    const { loaded, total } = e.nativeEvent;
    if (!total) return;
    const f = Math.round((loaded / total) * 100) / 100;
    if (viewProgress?.key !== key || viewProgress.f !== f) setViewProgress({ key, f });
  };
  /**
   * Overlays the loading view on a remote image until it has drawn. The wrapper stays once
   * it has drawn, so the image isn't remounted (and fetched again) when the overlay goes.
   */
  const withLoading = (el: ReactElement): ReactElement =>
    remote ? (
      <View>
        {el}
        {shown !== key ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
            <PageLoading pageNumber={pageNumber} progress={viewProgress?.key === key ? viewProgress.f : null} />
          </View>
        ) : null}
      </View>
    ) : (
      el
    );
  const onLoad = (e: { nativeEvent: { source: { width: number; height: number } } }) => {
    setShown(key);
    const s = e.nativeEvent.source;
    if (s.width && s.height) {
      setRatio(s.height / s.width);
      if (!size || size.w !== s.width || size.h !== s.height) setNatural({ key, w: s.width, h: s.height });
    }
  };
  const onError = () => setState({ key, status: 'error', error: new SourceError('PARSE', 'Unsupported image format') });

  if (img.tiles) {
    // Tiles: draw each output cell from the scrambled image (spec 04 §4.6).
    const w = width;
    const h = ratio ? w * ratio : boxH;
    const fitH = !webtoon && h > height ? height : h;
    const scale = fitH / h;
    const W = w * scale;
    return (
      <View accessibilityLabel={label} style={{ width, height: webtoon ? h : height, alignItems: 'center', justifyContent: 'center' }}>
        {/* Invisible copy to learn the intrinsic size. */}
        {!ratio ? <Image source={sourceOf(img)} style={{ width: 1, height: 1, opacity: 0 }} onLoad={onLoad} onError={onError} /> : null}
        {ratio ? (
          <View testID={`${testIDPrefix}-tiles-${pageNumber}`} style={{ width: W, height: fitH }}>
            {tileRects(W, fitH, img.tiles.cols, img.tiles.rows, img.tiles.order).map((r, i) => (
              <View key={i} style={{ position: 'absolute', left: r.dx, top: r.dy, width: r.w, height: r.h, overflow: 'hidden' }}>
                <Image source={sourceOf(img)} style={{ position: 'absolute', left: -r.sx, top: -r.sy, width: W, height: fitH }} />
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
  }

  if (pageSlices) {
    // Slices stacked at the page width; paged mode scrolls them.
    const scale = width / pageSlices[0]!.width;
    const column = (
      <View testID={`${testIDPrefix}-slices-${pageNumber}`}>
        {pageSlices.map((sl) => (
          <Image key={sl.uri} source={{ uri: sl.uri }} style={{ width, height: sl.height * scale }} />
        ))}
      </View>
    );
    return webtoon ? (
      <View accessibilityLabel={label}>{column}</View>
    ) : (
      <ScrollView style={{ width, height }} accessibilityLabel={label}>
        {column}
      </ScrollView>
    );
  }

  const cropped = pageCrop !== NO_CROP && (pageCrop.left || pageCrop.top || pageCrop.right || pageCrop.bottom);
  if (size && (half || cropped)) {
    const l = croppedLayout(size.w, size.h, pageCrop, width, height, half, webtoon ? 'width' : 'contain');
    return withLoading(
      <View accessibilityLabel={label} style={{ width, height: webtoon ? l.frameH : height, alignItems: 'center', justifyContent: 'center' }}>
        <View testID={`${testIDPrefix}-frame-${pageNumber}${half ? `-${half}` : ''}`} style={{ width: l.frameW, height: l.frameH, overflow: 'hidden' }}>
          <Image testID={`${testIDPrefix}-image-${pageNumber}`} source={sourceOf(img)} style={{ position: 'absolute', ...l.image }} onLoad={onLoad} onProgress={onProgress} onError={onError} />
          {layer(l.image)}
        </View>
      </View>,
    );
  }

  if (webtoon) {
    const image = (
      <Image testID={`${testIDPrefix}-image-${pageNumber}`} accessibilityLabel={label} source={sourceOf(img)} style={{ width, height: boxH }} resizeMode="contain" onLoad={onLoad} onProgress={onProgress} onError={onError} />
    );
    return withLoading(
      tr ? (
        <View style={{ width, height: boxH }}>
          {image}
          {layer(imageRect(tr.width, tr.height, width, boxH, 'contain'))}
        </View>
      ) : (
        image
      ),
    );
  }

  // Paged scale types. Fit width / smart fit on tall pages scroll vertically.
  const tall = ratio !== null && width * ratio > height;
  const scrollTall = (scaleType === 'fit_width' || (scaleType === 'smart_fit' && tall)) && ratio !== null;
  if (scrollTall) {
    return withLoading(
      <ScrollView style={{ width, height }} accessibilityLabel={label}>
        <Image testID={`${testIDPrefix}-image-${pageNumber}`} source={sourceOf(img)} style={{ width, height: width * ratio! }} onLoad={onLoad} onProgress={onProgress} onError={onError} />
        {layer({ left: 0, top: 0, width, height: width * ratio! })}
      </ScrollView>,
    );
  }
  // Fit height on a page wider than the screen: scroll sideways, starting at reader.zoomStart.
  const wideW = ratio !== null ? height / ratio : 0;
  if (scaleType === 'fit_height' && ratio !== null && wideW > width + 1) {
    const overflow = wideW - width;
    const side = zoomStart === 'auto' ? (rtl ? 'right' : 'left') : zoomStart;
    const x = side === 'left' ? 0 : side === 'right' ? overflow : overflow / 2;
    return (
      <ScrollView testID={`${testIDPrefix}-wide-${pageNumber}`} horizontal style={{ width, height }} contentOffset={{ x, y: 0 }} accessibilityLabel={label}>
        <Image testID={`${testIDPrefix}-image-${pageNumber}`} source={sourceOf(img)} style={{ width: wideW, height }} onLoad={onLoad} onError={onError} />
        {layer({ left: 0, top: 0, width: wideW, height })}
      </ScrollView>
    );
  }
  return withLoading(
    <View style={{ width, height }} accessibilityLabel={label}>
      <Image
        testID={`${testIDPrefix}-image-${pageNumber}`}
        source={sourceOf(img)}
        style={StyleSheet.absoluteFill}
        resizeMode={scaleType === 'original' ? 'center' : scaleType === 'fit_height' ? 'cover' : 'contain'}
        onLoad={onLoad}
        onProgress={onProgress}
        onError={onError}
      />
      {tr ? layer(imageRect(tr.width, tr.height, width, height, scaleType === 'original' ? 'center' : scaleType === 'fit_height' ? 'cover' : 'contain')) : null}
    </View>,
  );
}

const noSubscribe = () => () => {};

/** Mihon-style loader: a spinner until progress is known, then a rotating arc that fills with it. */
function PageLoading({ pageNumber, progress, testID }: { pageNumber: number; progress: number | null; testID?: string }) {
  const { t } = useTranslation();
  const pct = progress === null ? null : Math.round(progress * 100);
  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityLabel={t('reader.pageLabel', { page: pageNumber })}
      accessibilityValue={pct === null ? undefined : { min: 0, max: 100, now: pct }}
      style={{ alignItems: 'center', justifyContent: 'center', width: RING, height: RING }}
    >
      {progress === null || progress <= 0 ? <ActivityIndicator color={ARC} size={RING} /> : <ProgressRing progress={Math.min(1, progress)} />}
    </View>
  );
}

const RING = 44;
const STROKE = 4;
const ARC = '#B4A8FF';

/** A determinate arc from 12 o'clock, drawn as two clipped half rings, spinning like Mihon's. */
function ProgressRing({ progress }: { progress: number }) {
  const [spin] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 1400, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const half = RING / 2;
  const ring = { width: RING, height: RING, borderRadius: half, borderWidth: STROKE, borderColor: ARC } as const;
  // Each half shows a half ring rotated in from the other side: right half covers 0-50%, left 50-100%.
  const right = Math.min(progress, 0.5) * 360;
  const left = Math.max(0, progress - 0.5) * 360;
  return (
    <Animated.View style={{ width: RING, height: RING, transform: [{ rotate }] }}>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: half, borderWidth: STROKE, borderColor: '#FFFFFF1F' }} />
      <View style={{ position: 'absolute', left: half, width: half, height: RING, overflow: 'hidden' }}>
        <View style={{ position: 'absolute', left: -half, width: RING, height: RING, transform: [{ rotate: `${right}deg` }] }}>
          <View style={{ width: half, height: RING, overflow: 'hidden' }}>
            <View style={ring} />
          </View>
        </View>
      </View>
      <View style={{ position: 'absolute', left: 0, width: half, height: RING, overflow: 'hidden' }}>
        <View style={{ width: RING, height: RING, transform: [{ rotate: `${left}deg` }] }}>
          <View style={{ position: 'absolute', left: half, width: half, height: RING, overflow: 'hidden' }}>
            <View style={{ ...ring, marginLeft: -half }} />
          </View>
        </View>
      </View>
    </Animated.View>
  );
}

function PageError({
  error,
  sourceName,
  onRetry,
  onOpenWebView,
  pageNumber,
  half,
  cropBorders = false,
  wantAnalysis = false,
  tools = null,
  zoomStart = 'auto',
  rtl = false,
  knownSize,
  onSize,
  onAnalysis,
}: {
  error: SourceError;
  sourceName: string;
  onRetry: () => void;
  onOpenWebView?: () => void;
  pageNumber: number;
  /** Dual-page split: show one half of a spread. */
  half?: Half;
  cropBorders?: boolean;
  /** Analyse even without crop (automatic background). */
  wantAnalysis?: boolean;
  tools?: PageTools | null;
  /** reader.zoomStart for pages wider than the screen (fit height). */
  zoomStart?: 'auto' | 'left' | 'right' | 'center';
  rtl?: boolean;
  /** Natural size already learned by another view of this page (split halves). */
  knownSize?: { w: number; h: number } | undefined;
  /** Natural size, once known (dual-page split). */
  onSize?: (w: number, h: number) => void;
  onAnalysis?: (a: { background: string }) => void;
}) {
  const { t } = useTranslation();
  const d = describeError(t, error, sourceName);
  return (
    <View style={{ alignItems: 'center', gap: spacing.md }}>
      <Text style={{ color: '#ddd', textAlign: 'center' }}>{error.detail === 'Unsupported image format' ? t('reader.unsupported') : d.message}</Text>
      <Button testID={`page-retry-${pageNumber}`} kind="secondary" label={t('common.retry')} onPress={onRetry} />
      {error.code === 'CHALLENGE' && onOpenWebView ? <Button kind="secondary" label={t('reader.openWebView')} onPress={onOpenWebView} /> : null}
    </View>
  );
}

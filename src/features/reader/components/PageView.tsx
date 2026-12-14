import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Image, ScrollView, StyleSheet, View, type ImageURISource } from 'react-native';

import { tileRects } from '../../../domain/reader/layout';
import type { PageImage, ReaderPage } from '../../../domain/reader/pages';
import { SourceError } from '../../../domain/sources/errors';
import { Button, Text } from '../../../ui/components';
import { spacing } from '../../../ui/theme/tokens';
import { describeError } from '../../shared/errors';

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
}) {
  const { t } = useTranslation();
  const key = page.kind === 'local' ? page.image.uri : `${page.info.imageUrl ?? page.info.pageUrl}#${page.index}`;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Loaded>({ key, status: 'loading' });
  const [ratio, setRatio] = useState<number | null>(null);
  const current: Loaded = state.key === key ? state : { key, status: 'loading' };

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

  if (current.status !== 'ready') {
    return (
      <View accessibilityLabel={label} style={{ width, height: webtoon ? height * 0.8 : height, alignItems: 'center', justifyContent: 'center', padding: spacing.lg }}>
        {current.status === 'loading' ? (
          <ActivityIndicator testID={`page-loading-${pageNumber}`} color="#888" />
        ) : (
          <PageError error={current.error} sourceName={sourceName} onRetry={() => { setState({ key, status: 'loading' }); setAttempt((a) => a + 1); }} onOpenWebView={onOpenWebView} pageNumber={pageNumber} />
        )}
      </View>
    );
  }

  const img = current.image;
  const onLoad = (e: { nativeEvent: { source: { width: number; height: number } } }) => {
    const s = e.nativeEvent.source;
    if (s.width && s.height) setRatio(s.height / s.width);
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
          <View testID={`page-tiles-${pageNumber}`} style={{ width: W, height: fitH }}>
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

  if (webtoon) {
    return <Image testID={`page-image-${pageNumber}`} accessibilityLabel={label} source={sourceOf(img)} style={{ width, height: boxH }} resizeMode="contain" onLoad={onLoad} onError={onError} />;
  }

  // Paged scale types. Fit width / smart fit on tall pages scroll vertically.
  const tall = ratio !== null && width * ratio > height;
  const scrollTall = (scaleType === 'fit_width' || (scaleType === 'smart_fit' && tall)) && ratio !== null;
  if (scrollTall) {
    return (
      <ScrollView style={{ width, height }} accessibilityLabel={label}>
        <Image testID={`page-image-${pageNumber}`} source={sourceOf(img)} style={{ width, height: width * ratio! }} onLoad={onLoad} onError={onError} />
      </ScrollView>
    );
  }
  return (
    <View style={{ width, height }} accessibilityLabel={label}>
      <Image
        testID={`page-image-${pageNumber}`}
        source={sourceOf(img)}
        style={StyleSheet.absoluteFill}
        resizeMode={scaleType === 'original' ? 'center' : scaleType === 'fit_height' ? 'cover' : 'contain'}
        onLoad={onLoad}
        onError={onError}
      />
    </View>
  );
}

function PageError({
  error,
  sourceName,
  onRetry,
  onOpenWebView,
  pageNumber,
}: {
  error: SourceError;
  sourceName: string;
  onRetry: () => void;
  onOpenWebView?: () => void;
  pageNumber: number;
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

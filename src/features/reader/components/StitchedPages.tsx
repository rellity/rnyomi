import { useCallback, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import type { PageImage, PageProgress, ReaderPage } from '../../../domain/reader/pages';
import { PageView, type ScaleType } from './PageView';

/**
 * RDR-21: several source pages (slices of one real page) shown as one, joined
 * top to bottom without gaps. Paged modes scale the joined page like a single
 * page; webtoon modes show it at full width.
 */
export function StitchedPages({
  pages,
  load,
  progress,
  width,
  height,
  webtoon,
  scaleType,
  sourceName,
  onOpenWebView,
}: {
  pages: ReaderPage[];
  load: (p: ReaderPage) => Promise<PageImage>;
  progress?: PageProgress;
  width: number;
  height: number;
  webtoon: boolean;
  scaleType: ScaleType;
  sourceName: string;
  onOpenWebView?: (page: ReaderPage) => void;
}) {
  // Height / width of each slice, once its image has loaded.
  const [ratios, setRatios] = useState<Record<number, number>>({});
  const onSize = useCallback(
    (index: number) => (w: number, h: number) => setRatios((r) => (r[index] === h / w ? r : { ...r, [index]: h / w })),
    [],
  );
  const sizers = useMemo(() => new Map(pages.map((p) => [p.index, onSize(p.index)])), [pages, onSize]);
  const known = pages.every((p) => ratios[p.index] !== undefined);
  const total = pages.reduce((sum, p) => sum + (ratios[p.index] ?? 0), 0);

  // Fit the joined page: fit width (and webtoon) use the full width, the rest fit the screen.
  const fitWidth = webtoon || scaleType === 'fit_width';
  const colW = !known || fitWidth ? width : Math.min(width, height / total);
  const column = (
    <View testID={`page-stitch-${pages[0]!.index + 1}`} style={{ width: colW }}>
      {pages.map((p) => (
        <PageView
          key={p.index}
          page={p}
          load={load}
          {...(progress ? { progress } : {})}
          width={colW}
          // Until a slice has loaded, each takes an equal share of the screen.
          height={webtoon ? height : height / pages.length / 0.8}
          webtoon
          scaleType={scaleType}
          sourceName={sourceName}
          pageNumber={p.index + 1}
          onSize={sizers.get(p.index)}
          {...(onOpenWebView && p.kind === 'remote' && p.info.pageUrl ? { onOpenWebView: () => onOpenWebView(p) } : {})}
        />
      ))}
    </View>
  );
  if (webtoon) return column;
  if (fitWidth && known && width * total > height) {
    return (
      <ScrollView nestedScrollEnabled style={{ width, height }} contentContainerStyle={{ alignItems: 'center' }} showsVerticalScrollIndicator={false}>
        {column}
      </ScrollView>
    );
  }
  return <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>{column}</View>;
}

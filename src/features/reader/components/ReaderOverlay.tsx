import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Tag, Text } from '../../../ui/components';
import { spacing } from '../../../ui/theme/tokens';

const BAR = 'rgba(20,18,28,0.92)';

function IconButton({ icon, label, onPress, disabled, testID }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}
    >
      <MaterialCommunityIcons name={icon} size={24} color="#fff" />
    </Pressable>
  );
}

/** How far each shown page has loaded (0..1); the bar redraws when it changes. */
export interface PageLoadState {
  get(index: number): number;
  subscribe(listener: () => void): () => void;
}

const SEG_CURRENT = '#B4A8FF';
const SEG_LOADED = 'rgba(255,255,255,0.85)';
const SEG_EMPTY = 'rgba(255,255,255,0.18)';

/** Redraws on load-state changes, at most once per frame (downloads report often). */
function useLoadVersion(state: PageLoadState | undefined): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!state) return;
    let frame: ReturnType<typeof requestAnimationFrame> | null = null;
    const unsubscribe = state.subscribe(() => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        setVersion((v) => v + 1);
      });
    });
    return () => {
      unsubscribe();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [state]);
  return version;
}

/**
 * Page bar "1 … N" as one segment per page (mirrored in RTL): the current page
 * is purple, loaded pages white, the rest grey (a downloading page fills up).
 * Tap or drag to seek.
 */
function PageSlider({ page, total, rtl, onSeek, loaded }: { page: number; total: number; rtl: boolean; onSeek: (i: number) => void; loaded?: PageLoadState }) {
  const { t } = useTranslation();
  const [w, setW] = useState(1);
  useLoadVersion(loaded);
  const seek = (e: GestureResponderEvent) => {
    let f = Math.min(1, Math.max(0, e.nativeEvent.locationX / w));
    if (rtl) f = 1 - f;
    onSeek(Math.min(total - 1, Math.floor(f * total)));
  };
  // Gaps shrink as pages get many, so long chapters still fit.
  const gap = total <= 30 ? 3 : total <= 80 ? 2 : total <= 160 ? 1 : 0;
  const round = total <= 60 ? 2 : 1;
  return (
    <View
      testID="page-slider"
      accessibilityRole="adjustable"
      accessibilityLabel={t('reader.slider')}
      accessibilityValue={{ min: 1, max: total, now: page + 1 }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => onSeek(Math.min(total - 1, Math.max(0, page + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))}
      onLayout={(e) => setW(e.nativeEvent.layout.width || 1)}
      onStartShouldSetResponder={() => true}
      onResponderGrant={seek}
      onResponderMove={seek}
      style={{ flex: 1, height: 48, justifyContent: 'center', paddingHorizontal: spacing.xs }}
    >
      <View pointerEvents="none" style={{ flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', height: 14, gap }}>
        {Array.from({ length: total }, (_, i) => {
          // The current page stays easy to spot even when segments are a few pixels wide.
          if (i === page) return <View key={i} testID={`page-seg-${i}-current`} style={{ flex: 1, minWidth: 6, height: 14, borderRadius: 3, backgroundColor: SEG_CURRENT }} />;
          const f = Math.max(0, Math.min(1, loaded?.get(i) ?? 0));
          return (
            <View key={i} testID={`page-seg-${i}-${f >= 1 ? 'loaded' : 'empty'}`} style={{ flex: 1, height: 6, borderRadius: round, backgroundColor: f >= 1 ? SEG_LOADED : SEG_EMPTY, overflow: 'hidden' }}>
              {f > 0 && f < 1 ? <View style={{ position: 'absolute', top: 0, bottom: 0, [rtl ? 'right' : 'left']: 0, width: `${f * 100}%`, backgroundColor: SEG_LOADED }} /> : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

export function ReaderOverlay({
  title,
  chapterName,
  bookmarked,
  incognito,
  page,
  total,
  rtl,
  hasPrev,
  hasNext,
  onBack,
  onBookmark,
  onWebView,
  onShare,
  onSettings,
  translating,
  onTranslate,
  onSeek,
  onPrevChapter,
  onNextChapter,
  loaded,
}: {
  title: string;
  chapterName: string;
  bookmarked: boolean;
  incognito: boolean;
  page: number;
  total: number;
  rtl: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  onBack: () => void;
  onBookmark: () => void;
  onWebView?: () => void;
  onShare?: () => void;
  onSettings: () => void;
  /** TRN-01: whether this series is translated; the button toggles it. */
  translating?: boolean;
  onTranslate?: () => void;
  onSeek: (i: number) => void;
  onPrevChapter: () => void;
  onNextChapter: () => void;
  /** Load state of each shown page, for the page bar. */
  loaded?: PageLoadState;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <>
      <View testID="reader-overlay" style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top, backgroundColor: BAR, flexDirection: 'row', alignItems: 'center' }}>
        <IconButton testID="reader-back" icon="arrow-left" label={t('reader.back')} onPress={onBack} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: '#fff' }}>
            {title}
          </Text>
          <Text numberOfLines={1} variant="caption" style={{ color: '#bbb' }}>
            {chapterName}
          </Text>
        </View>
        {incognito ? <Tag label={t('reader.incognito')} /> : null}
        <IconButton testID="reader-bookmark" icon={bookmarked ? 'bookmark' : 'bookmark-outline'} label={bookmarked ? t('reader.unbookmark') : t('reader.bookmark')} onPress={onBookmark} />
        {onWebView ? <IconButton icon="web" label={t('reader.webview')} onPress={onWebView} /> : null}
        {onShare ? <IconButton testID="reader-share" icon="share-variant" label={t('reader.share')} onPress={onShare} /> : null}
        {onTranslate ? (
          <IconButton
            testID="reader-translate"
            icon={translating ? 'translate-off' : 'translate'}
            label={translating ? t('translate.reader.off') : t('translate.reader.on')}
            onPress={onTranslate}
          />
        ) : null}
        <IconButton testID="reader-settings" icon="cog-outline" label={t('reader.settings')} onPress={onSettings} />
      </View>
      <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, paddingBottom: insets.bottom, backgroundColor: BAR }}>
        <View style={{ flexDirection: rtl ? 'row-reverse' : 'row', alignItems: 'center', paddingHorizontal: spacing.sm }}>
          <IconButton testID="reader-prev-chapter" icon={rtl ? 'skip-next' : 'skip-previous'} label={t('reader.prevChapterButton')} disabled={!hasPrev} onPress={onPrevChapter} />
          <PageSlider page={Math.min(Math.max(page, 0), Math.max(0, total - 1))} total={total} rtl={rtl} onSeek={onSeek} {...(loaded ? { loaded } : {})} />
          <IconButton testID="reader-next-chapter" icon={rtl ? 'skip-previous' : 'skip-next'} label={t('reader.nextChapterButton')} disabled={!hasNext} onPress={onNextChapter} />
        </View>
        <Text style={{ color: '#ddd', textAlign: 'center', paddingBottom: spacing.sm }}>{t('reader.pageOf', { page: Math.min(Math.max(page, 0), total - 1) + 1, total })}</Text>
      </View>
    </>
  );
}

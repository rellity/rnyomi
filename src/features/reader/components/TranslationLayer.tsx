import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
import { Text, View } from 'react-native';

import { fitFontSize } from '../../../domain/translate/layout';
import type { PageState } from '../../../domain/translate/TranslationService';
import type { PageTranslation } from '../../../domain/translate/types';

/** What PageView needs to draw translations (TRN-04). */
export interface ReaderTranslation {
  chapterId: number;
  /** Translations are drawn (the series has translation on). */
  visible: boolean;
  state(chapterId: number, index: number): PageState;
  subscribe(l: () => void): () => void;
}

export const TranslationContext = createContext<ReaderTranslation | null>(null);

const NONE: PageState = { status: 'none' };
const noSubscribe = () => () => undefined;

/** The page's translation while translations are visible for this chapter. */
export function usePageTranslation(index: number): PageTranslation | null {
  const ctx = useContext(TranslationContext);
  const subscribe = useCallback((l: () => void) => (ctx ? ctx.subscribe(l) : noSubscribe()), [ctx]);
  const state = useSyncExternalStore(subscribe, () => (ctx?.visible ? ctx.state(ctx.chapterId, index) : NONE));
  return state.status === 'ready' && state.translation.regions.length ? state.translation : null;
}

/** Draws each translated region over the image shown at `rect` (in the parent's coordinates). */
export function TranslationLayer({
  translation,
  rect,
  testID,
}: {
  translation: PageTranslation;
  rect: { left: number; top: number; width: number; height: number };
  testID?: string;
}) {
  const k = rect.width / translation.width;
  return (
    <View testID={testID} pointerEvents="none" style={{ position: 'absolute', left: rect.left, top: rect.top, width: rect.width, height: rect.height }}>
      {translation.regions.map((r, i) => {
        const w = r.box.width * k;
        const h = r.box.height * k;
        const size = fitFontSize(r.translation, w - 4, h - 4);
        return (
          <View
            key={i}
            style={{
              position: 'absolute',
              left: r.box.x * k,
              top: r.box.y * k,
              width: w,
              height: h,
              alignItems: 'center',
              justifyContent: 'center',
              padding: 2,
              borderRadius: Math.min(8, h / 4),
              backgroundColor: r.kind === 'narration' || r.kind === 'sign' ? 'rgba(255,252,235,0.96)' : 'rgba(255,255,255,0.96)',
            }}
          >
            <Text
              style={{ color: '#111', fontSize: size, lineHeight: size * 1.2, textAlign: 'center', fontWeight: r.kind === 'sfx' ? '700' : '500', fontStyle: r.kind === 'thought' ? 'italic' : 'normal' }}
            >
              {r.translation}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

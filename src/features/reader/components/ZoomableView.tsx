import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { DOUBLE_TAP_ZOOM, MAX_ZOOM, MIN_ZOOM } from '../../../domain/reader/display';

export type EdgeDir = 'left' | 'right' | 'up' | 'down';

/** How far a finger may move and still tap (px). */
const TAP_SLOP = 16;

/**
 * Pinch (1×–5×), double-tap (fit ↔ 2× at the tap point) and pan clamped to the
 * page (reader zoom, RDR-05). While zoomed, the parent pager must stop
 * scrolling (`onZoomChange`); dragging past an edge by 48 px reports
 * `onEdge`, which the reader turns into a page change. Single taps are
 * reported with their position (tap zones). Give it a `key` per page so a
 * new page starts unzoomed.
 */
export function ZoomableView({
  width,
  height,
  children,
  onTap,
  onZoomChange,
  onEdge,
  initialX = 0,
  axis = 'both',
  resetSignal,
  testID,
}: {
  width: number;
  height: number;
  children: ReactNode;
  onTap: (x: number, y: number) => void;
  onZoomChange?: (zoomed: boolean) => void;
  onEdge?: (dir: EdgeDir) => void;
  /** reader.zoomStart offset for pages wider than the viewport. */
  initialX?: number;
  /**
   * 'x' (webtoon): the list keeps vertical scrolling, so the pan only moves
   * the zoomed strip sideways.
   */
  axis?: 'both' | 'x';
  /** Changing this zooms out (the reader moved to another page while this one was zoomed). */
  resetSignal?: number;
  testID?: string;
}) {
  // The pan is enabled only while zoomed, so it never takes swipes from the pager.
  // Tagged with the reset signal it was set under: a reset makes it read as unzoomed.
  const [zoomedState, setZoomedState] = useState({ on: false, at: resetSignal });
  const zoomedJs = zoomedState.on && zoomedState.at === resetSignal;
  const scale = useSharedValue(1);
  // Where an animated zoom is heading; pan limits use it so panning during the animation is right.
  const target = useSharedValue(1);
  const tx = useSharedValue(initialX);
  const ty = useSharedValue(0);
  const start = useSharedValue({ scale: 1, x: 0, y: 0 });
  const zoomed = useSharedValue(false);

  const lastReset = useRef(resetSignal);
  useEffect(() => {
    if (resetSignal === lastReset.current) return;
    lastReset.current = resetSignal;
    if (!zoomed.get() && target.get() <= 1.01) return;
    target.set(1);
    scale.set(1);
    tx.set(initialX);
    ty.set(0);
    zoomed.set(false);
  }, [resetSignal, zoomed, target, scale, tx, ty, initialX]);

  const report = (z: boolean) => {
    setZoomedState({ on: z, at: resetSignal });
    onZoomChange?.(z);
  };
  const edge = (d: EdgeDir) => onEdge?.(d);
  const tap = (x: number, y: number) => onTap(x, y);

  const setZoomed = (z: boolean) => {
    'worklet';
    if (zoomed.get() !== z) {
      zoomed.set(z);
      scheduleOnRN(report, z);
    }
  };
  const limit = (s: number, size: number) => {
    'worklet';
    return Math.max(0, (size * s - size) / 2);
  };
  const clamp = (v: number, l: number) => {
    'worklet';
    return Math.min(l, Math.max(-l, v));
  };

  const pinch = Gesture.Pinch()
    .onStart(() => {
      start.set({ scale: scale.get(), x: tx.get(), y: ty.get() });
    })
    .onUpdate((e) => {
      const s = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM * 0.8, start.get().scale * e.scale));
      scale.set(s);
      target.set(s);
      tx.set(clamp(start.get().x * (s / start.get().scale), limit(s, width)));
      ty.set(clamp(start.get().y * (s / start.get().scale), limit(s, height)));
    })
    .onEnd(() => {
      if (scale.get() <= 1.01) {
        target.set(1);
        scale.set(withTiming(1));
        tx.set(withTiming(initialX));
        ty.set(withTiming(0));
        setZoomed(false);
      } else setZoomed(true);
    });

  const pan = (axis === 'x' ? Gesture.Pan().activeOffsetX([-12, 12]).failOffsetY([-12, 12]) : Gesture.Pan().minDistance(8))
    .enabled(zoomedJs)
    .onStart(() => {
      start.set({ scale: target.get(), x: tx.get(), y: ty.get() });
    })
    .onUpdate((e) => {
      if (!zoomed.get()) return;
      tx.set(clamp(start.get().x + e.translationX, limit(target.get(), width)));
      if (axis === 'both') ty.set(clamp(start.get().y + e.translationY, limit(target.get(), height)));
    })
    .onEnd((e) => {
      if (!zoomed.get()) return;
      const lx = limit(target.get(), width);
      const ly = limit(target.get(), height);
      const overX = start.get().x + e.translationX;
      const overY = start.get().y + e.translationY;
      if (overX - lx > 48) scheduleOnRN(edge, 'right');
      else if (-lx - overX > 48) scheduleOnRN(edge, 'left');
      else if (axis === 'x') return;
      else if (overY - ly > 48) scheduleOnRN(edge, 'down');
      else if (-ly - overY > 48) scheduleOnRN(edge, 'up');
    });

  // A tap that moves more than this is a swipe, never a tap (it would otherwise fire where the finger lifts).
  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .maxDuration(250)
    .maxDistance(TAP_SLOP)
    .onEnd((e) => {
      if (target.get() > 1.01) {
        target.set(1);
        scale.set(withTiming(1));
        tx.set(withTiming(initialX));
        ty.set(withTiming(0));
        setZoomed(false);
        return;
      }
      const to = DOUBLE_TAP_ZOOM;
      const cx = e.x - width / 2;
      const cy = e.y - height / 2;
      target.set(to);
      scale.set(withTiming(to));
      tx.set(withTiming(clamp(cx - (cx - tx.get()) * to, limit(to, width))));
      ty.set(withTiming(clamp(cy - (cy - ty.get()) * to, limit(to, height))));
      setZoomed(true);
    });

  const singleTap = Gesture.Tap()
    .maxDuration(250)
    .maxDistance(TAP_SLOP)
    .requireExternalGestureToFail(doubleTap)
    .onEnd((e) => {
      scheduleOnRN(tap, e.absoluteX, e.absoluteY);
    });

  if (testID) {
    pinch.withTestId(`${testID}-pinch`);
    pan.withTestId(`${testID}-pan`);
    doubleTap.withTestId(`${testID}-double`);
    singleTap.withTestId(`${testID}-tap`);
  }
  const gesture = Gesture.Simultaneous(pinch, pan, Gesture.Exclusive(doubleTap, singleTap));

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.get() }, { translateY: ty.get() }, { scale: scale.get() }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View testID={testID} collapsable={false} style={[{ width, height, overflow: 'hidden' }]}>
        <Animated.View style={[{ width, height }, style]}>{children}</Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

/**
 * A queue row with a drag handle: long-press the handle, drag, release. The
 * row follows the finger; on release `onMove` gets the number of rows moved.
 */
export function DraggableRow({
  testID,
  handleLabel,
  onMove,
  children,
}: {
  testID: string;
  handleLabel: string;
  onMove: (rows: number) => void;
  children: ReactNode;
}) {
  const [rowH, setRowH] = useState(56);
  const y = useSharedValue(0);
  const lifted = useSharedValue(0);
  const moved = (rows: number) => onMove(rows);

  const drag = Gesture.Pan()
    .activateAfterLongPress(200)
    .withTestId(`${testID}-drag`)
    .onStart(() => {
      lifted.set(1);
    })
    .onUpdate((e) => {
      y.set(e.translationY);
    })
    .onEnd((e) => {
      const rows = Math.round(e.translationY / rowH);
      y.set(withTiming(0, { duration: 120 }));
      lifted.set(0);
      if (rows !== 0) scheduleOnRN(moved, rows);
    });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: y.get() }],
    zIndex: lifted.get() ? 10 : 0,
    elevation: lifted.get() ? 6 : 0,
  }));

  return (
    <Animated.View testID={testID} style={style} onLayout={(e) => setRowH(e.nativeEvent.layout.height || 56)}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <GestureDetector gesture={drag}>
          <View accessibilityRole="adjustable" accessibilityLabel={handleLabel} style={{ width: 40, height: 48, alignItems: 'center', justifyContent: 'center' }}>
            <MaterialCommunityIcons name="drag-horizontal-variant" size={22} color="#888" />
          </View>
        </GestureDetector>
        <View style={{ flex: 1 }}>{children}</View>
      </View>
    </Animated.View>
  );
}

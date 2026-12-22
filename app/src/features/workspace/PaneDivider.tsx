import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View, type AccessibilityActionEvent, type ViewStyle } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';

import { useTheme } from '@/theme/ThemeProvider';

const ACCESSIBILITY_STEP = 24;
const HIT_WIDTH = 44;
// The web shows the resize cursor over the whole strip, as T3's web divider does.
const RESIZE_CURSOR = (Platform.OS === 'web' ? { cursor: 'col-resize' } : {}) as ViewStyle;

/**
 * The line between Chat and Practice, dragged to share the width differently. T3's workspace
 * divider (apps/mobile workspace-pane-divider.tsx): a 44-point strip centred on a hairline, which
 * becomes a 2-point line in the primary colour while it is dragged, and steps by 24 points for
 * VoiceOver. On the web it also lights up under the pointer, as T3's web divider does.
 */
export function PaneDivider(props: {
  readonly practiceWidth: number;
  readonly onResizeStart: () => void;
  /** Called with how far the pane has grown since the drag started. */
  readonly onResizeBy: (delta: number) => void;
  readonly onResizeEnd: () => void;
}) {
  const { colors } = useTheme();
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState(false);
  const pan = usePanGesture({
    runOnJS: true,
    activeOffsetX: [-4, 4],
    failOffsetY: [-24, 24],
    onActivate: () => {
      setDragging(true);
      props.onResizeStart();
    },
    // Practice is on the right, so dragging the line left makes it wider.
    onUpdate: (event) => props.onResizeBy(-event.translationX),
    onFinalize: () => {
      setDragging(false);
      props.onResizeEnd();
    },
  });

  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    props.onResizeStart();
    props.onResizeBy(event.nativeEvent.actionName === 'increment' ? ACCESSIBILITY_STEP : -ACCESSIBILITY_STEP);
    props.onResizeEnd();
  };

  const active = dragging || hovered;
  return (
    <GestureDetector gesture={pan}>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel="Width of the board"
        accessibilityValue={{ now: Math.round(props.practiceWidth), text: `${Math.round(props.practiceWidth)} points wide` }}
        accessibilityActions={[
          { name: 'increment', label: 'Make the board wider' },
          { name: 'decrement', label: 'Make the board narrower' },
        ]}
        onAccessibilityAction={onAccessibilityAction}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => setHovered(false)}
        style={[styles.strip, RESIZE_CURSOR]}
        testID="pane-divider"
      >
        <View
          pointerEvents="none"
          style={[
            styles.line,
            active
              ? { width: 2, backgroundColor: dragging ? colors.primary : colors.inputBorder }
              : { width: StyleSheet.hairlineWidth, backgroundColor: colors.border },
          ]}
        />
      </Pressable>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  strip: {
    width: HIT_WIDTH,
    marginHorizontal: -HIT_WIDTH / 2,
    alignSelf: 'stretch',
    alignItems: 'center',
    zIndex: 10,
  },
  line: { flex: 1 },
});

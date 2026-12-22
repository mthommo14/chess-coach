import { useEffect, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type TextStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { AppText } from './AppText';

// T3's work shimmer: a 72px band sweeps across the label in 1350ms, then pauses 1450ms.
const BAND_WIDTH = 72;
const SWEEP_MS = 1350;
const PAUSE_MS = 1450;
// T3 shapes the band with a gradient mask (0, .12, .55, 1, .55, .12, 0). Masks have no web
// support, so the band is built from narrow slices whose opacity follows the same curve.
const SLICE_OPACITY = [0.04, 0.12, 0.3, 0.55, 0.8, 1, 0.8, 0.55, 0.3, 0.12, 0.04, 0];
const SLICE_WIDTH = BAND_WIDTH / SLICE_OPACITY.length;

export interface ShimmerTextProps {
  readonly label: string;
  readonly color: string;
  readonly highlightColor: string;
  readonly textRole?: 'footnote' | 'label';
  readonly weight?: 'regular' | 'medium';
  readonly style?: TextStyle;
  readonly testID?: string;
}

/** A one-line label with T3's shimmer sweeping across it while work is running. */
export function ShimmerText(props: ShimmerTextProps) {
  const reducedMotion = useReducedMotion();
  const [width, setWidth] = useState(0);
  const x = useSharedValue(-BAND_WIDTH);

  useEffect(() => {
    if (reducedMotion || width <= 0) return;
    x.value = -BAND_WIDTH;
    x.value = withRepeat(
      withSequence(
        withTiming(width, { duration: SWEEP_MS, easing: Easing.linear }),
        withDelay(PAUSE_MS, withTiming(-BAND_WIDTH, { duration: 0 })),
      ),
      -1,
    );
    return () => cancelAnimation(x);
  }, [reducedMotion, width, x]);

  const bandStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  const text = (color: string) => (
    <AppText
      textRole={props.textRole ?? 'footnote'}
      weight={props.weight ?? 'regular'}
      color={color}
      numberOfLines={1}
      style={props.style}
    >
      {props.label}
    </AppText>
  );

  return (
    <View style={styles.root} testID={props.testID}>
      <View onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}>
        {text(props.color)}
      </View>
      {!reducedMotion && width > 0 ? (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.band, bandStyle]}
        >
          {SLICE_OPACITY.map((opacity, index) => (
            <Slice key={index} index={index} opacity={opacity} x={x} width={width}>
              {text(props.highlightColor)}
            </Slice>
          ))}
        </Animated.View>
      ) : null}
    </View>
  );
}

function Slice(props: {
  readonly index: number;
  readonly opacity: number;
  readonly x: SharedValue<number>;
  readonly width: number;
  readonly children: React.ReactNode;
}) {
  const offset = props.index * SLICE_WIDTH;
  // Counter the band's movement so the highlighted copy lines up with the label beneath.
  const innerStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -props.x.value - offset }],
  }));
  return (
    <View style={[styles.slice, { left: offset, opacity: props.opacity }]}>
      <Animated.View style={[{ width: props.width }, innerStyle]}>{props.children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { minWidth: 0, flexShrink: 1, overflow: 'hidden' },
  band: { position: 'absolute', top: 0, bottom: 0, left: 0, width: BAND_WIDTH },
  slice: { position: 'absolute', top: 0, bottom: 0, width: SLICE_WIDTH + 0.5, overflow: 'hidden' },
});

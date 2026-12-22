import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue, useReducedMotion, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';

import { AppText } from './AppText';

export interface SegmentOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  /** A dot after the label: something happened there while it was not selected. */
  readonly badge?: boolean;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
}

/**
 * T3's segmented control (components/ui/SegmentedControl.shared.tsx): a fully rounded track with
 * 3px of padding, a selection pill that slides in 160ms, the footnote size, bold when selected and
 * medium otherwise; the track is the prominent-action colour at 7% (light) or 10% (dark) over the
 * screen. Segments share the width equally, as T3 does when every label fits.
 */
export function SegmentedControl<Value extends string>(props: {
  readonly options: readonly SegmentOption<Value>[];
  readonly selected: Value;
  readonly onSelect: (value: Value) => void;
  readonly width: number;
  readonly testID?: string;
}) {
  const { colors, scheme } = useTheme();
  const reduceMotion = useReducedMotion();
  const [innerWidth, setInnerWidth] = useState(props.width - 6);
  const count = props.options.length;
  const segment = count > 0 ? innerWidth / count : 0;
  const index = Math.max(0, props.options.findIndex((option) => option.value === props.selected));
  const position = useDerivedValue(() => withTiming(index, { duration: reduceMotion ? 0 : 160 }));
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: position.value * segment }] }));
  const dark = scheme === 'dark';
  const track = colors.segmentTrack;
  const selectedColor = colors.segmentSelected;
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.track, { width: props.width, backgroundColor: track }]}
      onLayout={(event) => setInnerWidth(event.nativeEvent.layout.width - 6)}
      testID={props.testID}
    >
      {segment > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.pill,
            { width: segment, backgroundColor: selectedColor, shadowColor: colors.shadow },
            !dark && styles.pillShadow,
            pill,
          ]}
        />
      ) : null}
      {props.options.map((option) => {
        const selected = option.value === props.selected;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.accessibilityLabel ?? (option.badge ? `${option.label}, new` : option.label)}
            accessibilityState={{ selected }}
            onPress={() => props.onSelect(option.value)}
            hitSlop={{ top: 4, bottom: 4 }}
            style={({ pressed }) => [styles.segment, { width: segment }, pressed && styles.pressed]}
            testID={option.testID}
          >
            <View style={styles.labelRow}>
              <AppText
                textRole="footnote"
                weight={selected ? 'bold' : 'medium'}
                color={selected ? colors.foreground : colors.foregroundMuted}
                numberOfLines={1}
              >
                {option.label}
              </AppText>
              {option.badge ? (
                <View style={[styles.badge, { backgroundColor: colors.primary }]} testID={option.testID ? `${option.testID}-badge` : undefined} />
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: 999, padding: 3, minHeight: 36 },
  pill: { position: 'absolute', top: 3, bottom: 3, left: 3, borderRadius: 999 },
  pillShadow: { shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segment: { alignItems: 'center', justifyContent: 'center', borderRadius: 999, paddingHorizontal: space(2) },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  badge: { width: 7, height: 7, borderRadius: 3.5 },
  pressed: { opacity: 0.7 },
});

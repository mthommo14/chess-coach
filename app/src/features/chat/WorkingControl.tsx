import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { haptics } from '@/lib/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';
import { AppText } from '@/ui/AppText';
import { Icon } from '@/ui/Icon';

import { workingLabel, type WorkingStatus } from './workingStatus';

// T3's floating working control: a 44px capsule centred above the composer, with a round
// scroll-to-end button beside it when the reader has scrolled up.
export const CONTROL_HEIGHT = 44;
const CONTROL_GAP = 10;
const COMPOSER_CAPSULE_INSET = 6;
export const CONTROL_OVERLAY_OFFSET = CONTROL_HEIGHT + CONTROL_GAP - COMPOSER_CAPSULE_INSET;

export function WorkingControl(props: {
  readonly status: WorkingStatus | null;
  readonly showScrollToEnd: boolean;
  readonly onScrollToEnd: () => void;
}) {
  const { colors } = useTheme();
  const surface = {
    backgroundColor: colors.glassFallback,
    borderColor: colors.border,
    shadowColor: colors.shadow,
  };
  if (props.status === null && !props.showScrollToEnd) return null;
  return (
    <View pointerEvents="box-none" style={styles.overlay}>
      <View pointerEvents="box-none" style={styles.row}>
        {props.status ? (
          <Animated.View
            key={props.status.kind === 'working' ? `working-${props.status.startedAt}` : props.status.kind}
            entering={FadeIn.duration(180)}
            exiting={FadeOut.duration(120)}
            style={[styles.capsule, surface]}
            testID={`working-control-${props.status.kind}`}
          >
            <StatusLabel status={props.status} />
          </Animated.View>
        ) : null}
        {props.showScrollToEnd ? (
          <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Scroll to end"
              onPress={() => {
                haptics.selection();
                props.onScrollToEnd();
              }}
              style={({ pressed }) => [styles.round, surface, pressed && styles.pressed]}
              testID="scroll-to-end"
            >
              <Icon name="chevronDown" size={17} color={colors.icon} weight="semibold" />
            </Pressable>
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

function StatusLabel({ status }: { readonly status: WorkingStatus }) {
  const { colors } = useTheme();
  const now = useSecondClock(status.kind === 'working');
  if (status.kind === 'connection') {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${status.label}. Tap to try again.`}
        onPress={status.onPress}
        style={({ pressed }) => [styles.label, pressed && styles.pressed]}
      >
        <View style={[styles.dot, { backgroundColor: colors.dangerForeground }]} />
        <AppText textRole="label" weight="medium" numberOfLines={1} style={styles.text}>
          {status.label}
        </AppText>
      </Pressable>
    );
  }
  const label = status.kind === 'stopping' ? 'Stopping…' : workingLabel(status.startedAt, now);
  return (
    <View style={styles.label} accessible accessibilityLabel={label}>
      <ActivityIndicator size="small" color={colors.iconMuted} />
      <AppText textRole="label" weight="medium" tabular numberOfLines={1} style={styles.text}>
        {label}
      </AppText>
    </View>
  );
}

function useSecondClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', left: 0, right: 0, top: -CONTROL_OVERLAY_OFFSET, alignItems: 'center', zIndex: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space(4) },
  capsule: {
    height: CONTROL_HEIGHT,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  label: { height: CONTROL_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: space(2), paddingHorizontal: space(4) },
  text: { flexShrink: 1, maxWidth: 260 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  round: {
    width: CONTROL_HEIGHT,
    height: CONTROL_HEIGHT,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  pressed: { opacity: 0.7 },
});

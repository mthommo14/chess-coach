import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Icon } from '@/ui/Icon';
import { ShimmerText } from '@/ui/Shimmer';
import { useTheme } from '@/theme/ThemeProvider';

import { TOOL_ROW_HEIGHT } from './ToolRow';

/** T3's thinking row: a shimmering "Thinking" with a brain icon until content arrives. */
export function ThinkingRow() {
  const { colors } = useTheme();
  return (
    <Animated.View entering={FadeIn.duration(200)} style={styles.row} accessible accessibilityLabel="Thinking" testID="thinking-row">
      <View style={styles.iconSlot}>
        <Icon name="brain" size={14} color={colors.iconSubtle} />
      </View>
      <ShimmerText label="Thinking" color={colors.foregroundMuted} highlightColor={colors.foreground} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: TOOL_ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 5.25, paddingHorizontal: 1.75 },
  iconSlot: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
});

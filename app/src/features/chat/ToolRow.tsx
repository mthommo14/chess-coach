import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { AppText } from '@/ui/AppText';
import { Icon } from '@/ui/Icon';
import type { IconName } from '@/ui/icons';
import { ShimmerText } from '@/ui/Shimmer';
import { useTheme } from '@/theme/ThemeProvider';

import { haptics } from '@/lib/haptics';

import { toolGroupSummary, type ToolPart } from './toolGroups';

// T3's work log row: 28px tall, a 24px icon slot with a 14px icon, a 14px muted label.
export const TOOL_ROW_HEIGHT = 28;

function toolIcon(name: string): IconName {
  if (name.startsWith('show_') || name === 'set_find_move') return 'grid';
  if (name.includes('search') || name.includes('find')) return 'magnifyingglass';
  if (name.includes('profile') || name.includes('cluster') || name.includes('stats')) return 'chart';
  if (name.includes('set')) return 'grid';
  if (name.includes('library')) return 'books';
  return 'wrench';
}

/** One tool call: its label with a shimmer while it runs, its summary once it is done. */
export function ToolRow({ part, fresh }: { readonly part: ToolPart; readonly fresh: boolean }) {
  const { colors } = useTheme();
  const running = part.status === 'running';
  const failed = part.status === 'failed';
  const text =
    running || part.status === 'stopped'
      ? part.label
      : part.summary
        ? part.summary
        : part.label;
  return (
    <Animated.View
      entering={fresh ? FadeIn.duration(200) : undefined}
      style={styles.row}
      accessible
      accessibilityLabel={
        running ? `${part.label}, running` : failed ? `${text}, tool call failed` : part.status === 'stopped' ? `${part.label}, stopped` : text
      }
      testID={`tool-row-${part.status}`}
    >
      <View style={styles.iconSlot}>
        <Icon
          name={toolIcon(part.name)}
          size={14}
          color={running ? colors.foreground : colors.iconSubtle}
        />
      </View>
      {running ? (
        <ShimmerText label={text} color={colors.foregroundMuted} highlightColor={colors.foreground} />
      ) : (
        <AppText textRole="footnote" color={colors.foregroundMuted} numberOfLines={1} style={styles.label}>
          {text}
          {part.status === 'stopped' ? <AppText textRole="footnote" color={colors.foregroundMuted}> · stopped</AppText> : null}
        </AppText>
      )}
      {failed ? (
        <View style={styles.trailing} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Icon name="xmark" size={11} color={colors.dangerForeground} weight="semibold" />
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: TOOL_ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 5.25, paddingHorizontal: 1.75 },
  iconSlot: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1, minWidth: 0 },
  trailing: { width: 16, height: 16, alignItems: 'center', justifyContent: 'center', opacity: 0.4 },
  pressed: { opacity: 0.6 },
});

/**
 * A run of tool calls as one line, as T3's work log groups them: the running call with its
 * shimmer while the run works, then one past-tense line ("Read your profile and made a puzzle
 * set") that opens to show each call. A failed call shows on its own row,
 * unless the coach tried again and it worked.
 */
export function ToolGroup({ parts, fresh }: { readonly parts: readonly ToolPart[]; readonly fresh: boolean }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const running = parts.find((part) => part.status === 'running');
  if (running) return <ToolRow part={running} fresh={fresh} />;
  const failed = parts.filter(
    (part, index) => part.status === 'failed' && !parts.slice(index + 1).some((later) => later.name === part.name && later.status === 'ok'),
  );
  const stopped = parts.some((part) => part.status === 'stopped');
  const summary = toolGroupSummary(parts);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${summary}${stopped ? ', stopped' : ''}`}
        accessibilityState={{ expanded: open }}
        accessibilityHint={open ? 'Hides the steps' : 'Shows each step'}
        onPress={() => {
          haptics.selection();
          setOpen((value) => !value);
        }}
        hitSlop={{ top: 8, bottom: 8 }}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        testID="tool-group"
      >
        <View style={styles.iconSlot}>
          <Icon name={open ? 'chevronDown' : 'chevronRight'} size={12} color={colors.iconSubtle} weight="semibold" />
        </View>
        <AppText textRole="footnote" color={colors.foregroundMuted} numberOfLines={2} style={styles.label}>
          {summary}
          {stopped ? <AppText textRole="footnote" color={colors.foregroundMuted}> · stopped</AppText> : null}
        </AppText>
      </Pressable>
      {open ? parts.map((part) => <ToolRow key={part.id} part={part} fresh={false} />) : null}
      {!open ? failed.map((part) => <ToolRow key={part.id} part={part} fresh={false} />) : null}
    </View>
  );
}

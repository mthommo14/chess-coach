import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import type { BoardEvent } from '@/api/types';
import { Board } from '@/features/board/Board';
import { formatLine } from '@/features/puzzle/moveText';
import { haptics } from '@/lib/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';
import { AppText } from '@/ui/AppText';
import { Icon } from '@/ui/Icon';

/** The picture's size; smaller on the narrowest phones so the caption keeps its room. */
const SIZE = 104;
const SMALL_SIZE = 88;

/** What kind of thing the coach put on the board, in a few words. */
export function eventLabel(event: BoardEvent): string {
  if (event.kind === 'find_move') return 'Find the move';
  if (event.kind === 'line') return `A line, ${event.moves.length} ${event.moves.length === 1 ? 'move' : 'moves'}`;
  return 'A position';
}

/**
 * A small picture of what the coach put on the board, at that point in its reply. Tapping it puts
 * it back on the board and opens the Practice pane.
 */
export function BoardSnapshot(props: {
  readonly event: BoardEvent;
  readonly fresh: boolean;
  readonly onOpen: (event: BoardEvent) => void;
}) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const size = width < 360 ? SMALL_SIZE : SIZE;
  const { event } = props;
  const detail =
    event.kind === 'line'
      ? formatLine(event.fen, event.moves)
      : event.kind === 'find_move'
        ? `${event.fen.split(' ')[1] === 'b' ? 'Black' : 'White'} to move. ${event.prompt ?? ''}`.trim()
        : null;
  return (
    <Animated.View entering={props.fresh ? FadeIn.duration(220) : undefined}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${eventLabel(event)}: ${event.caption}. Opens it on the board.`}
        onPress={() => {
          haptics.selection();
          props.onOpen(event);
        }}
        style={({ pressed }) => [
          styles.card,
          { borderColor: colors.border, backgroundColor: pressed ? colors.groupedCard : colors.cardAlt },
        ]}
        testID={`board-snapshot-${event.kind}`}
      >
        <View pointerEvents="none">
          <Board
            fen={event.fen}
            orientation={event.orientation}
            size={size}
            lastMove={null}
            interactive={false}
            arrows={event.arrows}
            highlights={event.highlights}
            still
          />
        </View>
        <View style={styles.text}>
          <View style={styles.kindRow}>
            <AppText textRole="label" weight="semibold" color={colors.foregroundSecondary} numberOfLines={1} style={styles.flex}>
              {eventLabel(event)}
            </AppText>
            <Icon name="chevronRight" size={13} color={colors.iconSubtle} weight="semibold" />
          </View>
          <AppText textRole="footnote" numberOfLines={3}>
            {event.caption}
          </AppText>
          {detail ? (
            <AppText textRole="label" color={colors.foregroundMuted} numberOfLines={2}>
              {detail}
            </AppText>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: space(3),
    padding: space(2.5),
    borderRadius: 16,
    borderWidth: 1,
    marginVertical: space(1),
  },
  text: { flex: 1, minWidth: 0, gap: space(1), paddingTop: 1 },
  kindRow: { flexDirection: 'row', alignItems: 'center', gap: space(1) },
  flex: { flex: 1 },
});

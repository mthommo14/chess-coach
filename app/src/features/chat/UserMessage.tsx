import { useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useTimes } from '@/lib/useTimes';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';
import { AppText } from '@/ui/AppText';
import { Icon } from '@/ui/Icon';

import type { UserItem } from './chatReducer';

// T3's CollapsibleUserMessageBody: fold at 176px when the message is at least twice that.
const FOLDED_HEIGHT = 176;

export function UserMessage(props: {
  readonly item: UserItem;
  readonly maxWidth: number;
  readonly fresh: boolean;
}) {
  const { colors } = useTheme();
  const times = useTimes();
  const [height, setHeight] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const canFold = height !== null && height >= FOLDED_HEIGHT * 2;
  const folded = canFold && !expanded;
  return (
    <Animated.View
      entering={props.fresh ? FadeInDown.duration(220) : undefined}
      style={styles.row}
      testID="user-message"
    >
      <View style={[styles.bubble, { backgroundColor: colors.userBubble, maxWidth: props.maxWidth }]}>
        <View style={folded ? styles.folded : undefined}>
          <View onLayout={(event: LayoutChangeEvent) => setHeight(event.nativeEvent.layout.height)}>
            {props.item.answer ? (
              <AnswerBody move={props.item.answer.move} correct={props.item.answer.correct} />
            ) : (
              <AppText textRole="body" color={colors.userBubbleForeground} selectable>
                {props.item.text}
              </AppText>
            )}
          </View>
          {folded ? (
            <View pointerEvents="none" style={styles.fade}>
              <Svg width="100%" height="100%">
                <Defs>
                  <LinearGradient id={`fade-${props.item.id}`} x1="0" x2="0" y1="0" y2="1">
                    <Stop offset="0" stopColor={colors.userBubble} stopOpacity={0} />
                    <Stop offset="1" stopColor={colors.userBubble} stopOpacity={1} />
                  </LinearGradient>
                </Defs>
                <Rect width="100%" height="100%" fill={`url(#fade-${props.item.id})`} />
              </Svg>
            </View>
          ) : null}
        </View>
        {canFold ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setExpanded((value) => !value)}
            // Drawn 38.5 tall, as T3 draws it; the touch area still reaches 44 points.
            hitSlop={{ top: 3, bottom: 3 }}
            style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
          >
            <AppText textRole="label" weight="medium" color={colors.userBubbleForegroundMuted}>
              {expanded ? 'Show less' : 'Show full message'}
            </AppText>
          </Pressable>
        ) : null}
      </View>
      <AppText textRole="label" weight="medium" color={colors.foregroundSecondary} tabular style={styles.time}>
        {times.formatTime(props.item.createdAt)}
      </AppText>
    </Animated.View>
  );
}

/** His answer to a move the coach asked him to find: the move he played on the board, and whether it was right. */
function AnswerBody(props: { readonly move: string; readonly correct: boolean }) {
  const { colors } = useTheme();
  return (
    <View accessible accessibilityLabel={`Played ${props.move} on the board, ${props.correct ? 'right' : 'not the move'}`}>
      <AppText textRole="label" weight="medium" color={colors.userBubbleForegroundMuted} style={styles.context}>
        Played on the board
      </AppText>
      <View style={styles.answerRow} testID="user-answer">
        <AppText textRole="body" weight="semibold" color={colors.userBubbleForeground}>
          {props.move}
        </AppText>
        <Icon
          name={props.correct ? 'checkmark' : 'xmark'}
          size={15}
          weight="semibold"
          color={props.correct ? colors.successForeground : colors.dangerForeground}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  answerRow: { flexDirection: 'row', alignItems: 'center', gap: space(1.5) },
  row: { alignItems: 'flex-end', marginBottom: space(2) },
  bubble: {
    borderRadius: 20,
    paddingHorizontal: space(3.5),
    paddingTop: space(2.5),
    paddingBottom: space(2.5),
    minWidth: 0,
  },
  folded: { maxHeight: FOLDED_HEIGHT, overflow: 'hidden' },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: space(7) },
  context: { marginBottom: 2 },
  toggle: { marginTop: space(1.5), minHeight: 38.5, alignItems: 'flex-end', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
  time: { marginTop: space(1), paddingRight: 1.75 },
});

import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import type { LessonSummary, PuzzleSetSummary } from '@/api/types';
import { setStatus, useSetProgress, type SetStatus } from '@/features/puzzle/setProgress';
import { useSetSummary } from '@/features/puzzle/setSummaries';
import { haptics } from '@/lib/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/Button';
import type { IconName } from '@/ui/icons';

/** The card for a puzzle set the coach created, in the shape of T3's ProposedPlanCard. */
export function PuzzleSetCard({
  set,
  fresh,
  onOpen,
}: {
  readonly set: PuzzleSetSummary;
  readonly fresh: boolean;
  /** Opens the set on the board; `restart` plays a finished set again. */
  readonly onOpen: (set: PuzzleSetSummary, restart: boolean) => void;
}) {
  const summary = useSetSummary(set);
  const status = setStatus(summary, useSetProgress(set.id));
  const action = cardAction(status);
  const open = () => {
    haptics.selection();
    onOpen(set, status.kind === 'done');
  };
  return (
    <Card fresh={fresh} testID="puzzle-set-card" title={summary.title} about={cardProgress(status)} text={summary.rationale}>
      <Button
        label={action.label}
        tone={status.kind === 'done' ? 'secondary' : 'primary'}
        icon={action.icon}
        onPress={open}
        testID="puzzle-set-start"
      />
    </Card>
  );
}

/** The card for a lesson the coach built. The phone has no lesson screen, so there it opens the lesson's puzzles. */
export function LessonCard(props: {
  readonly lesson: LessonSummary;
  readonly fresh: boolean;
  readonly onOpen?: (lesson: LessonSummary) => void;
  readonly onPuzzles: (setId: string) => void;
}) {
  const { lesson, onOpen, onPuzzles } = props;
  const lines = `${lesson.line_count} ${lesson.line_count === 1 ? 'line' : 'lines'} · You play ${lesson.side === 'white' ? 'White' : 'Black'}`;
  const setId = lesson.puzzle_set_id;
  const text = onOpen
    ? 'Step through each line, then play it from memory.'
    : `The lines are on the computer, under Openings.${setId ? ' Its puzzles are here.' : ''}`;
  return (
    <Card fresh={props.fresh} testID="lesson-card" title={lesson.title} about={lines} text={text}>
      {onOpen ? (
        <Button label="Open the lesson" tone="primary" icon="arrowRight" onPress={() => onOpen(lesson)} testID="lesson-open" />
      ) : setId ? (
        <Button label="Lesson puzzles" tone="primary" icon="arrowRight" onPress={() => onPuzzles(setId)} testID="lesson-puzzles" />
      ) : null}
    </Card>
  );
}

function Card(props: {
  readonly fresh: boolean;
  readonly testID: string;
  readonly title: string;
  readonly about: string;
  readonly text: string;
  readonly children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Animated.View
      entering={props.fresh ? FadeIn.duration(220) : undefined}
      style={[styles.card, { borderColor: colors.border, backgroundColor: colors.cardAlt }]}
      testID={props.testID}
    >
      <View>
        <AppText textRole="body" weight="bold" accessibilityRole="header">
          {props.title}
        </AppText>
        <AppText textRole="label" color={colors.foregroundMuted} tabular testID={`${props.testID}-progress`}>
          {props.about}
        </AppText>
      </View>
      <AppText textRole="footnote" color={colors.foregroundSecondary}>
        {props.text}
      </AppText>
      {props.children}
    </Animated.View>
  );
}

function cardProgress(status: SetStatus): string {
  const puzzles = `${status.total} ${status.total === 1 ? 'puzzle' : 'puzzles'}`;
  if (status.kind === 'in_progress') return `${puzzles} · ${status.done} done`;
  if (status.kind === 'done') return `${puzzles} · done, ${status.firstTry} first try`;
  return puzzles;
}

function cardAction(status: SetStatus): { readonly label: string; readonly icon: IconName } {
  if (status.kind === 'in_progress') return { label: `Continue · ${status.done + 1} of ${status.total}`, icon: 'arrowRight' };
  if (status.kind === 'done') return { label: 'Play again', icon: 'retry' };
  return { label: 'Start', icon: 'arrowRight' };
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, borderWidth: 1, padding: space(4), gap: space(3), marginVertical: space(1) },
});

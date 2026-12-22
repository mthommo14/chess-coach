import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import type { PuzzleSetSummary } from '@/api/types';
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
  const { colors } = useTheme();
  const summary = useSetSummary(set);
  const status = setStatus(summary, useSetProgress(set.id));
  const action = cardAction(status);
  const open = () => {
    haptics.selection();
    onOpen(set, status.kind === 'done');
  };
  return (
    <Animated.View
      entering={fresh ? FadeIn.duration(220) : undefined}
      style={[styles.card, { borderColor: colors.border, backgroundColor: colors.cardAlt }]}
      testID="puzzle-set-card"
    >
      <View style={styles.header}>
        <View style={styles.titleColumn}>
          <AppText textRole="body" weight="bold" accessibilityRole="header">
            {summary.title}
          </AppText>
          <AppText textRole="label" color={colors.foregroundMuted} tabular testID="puzzle-set-card-progress">
            {cardProgress(status)}
          </AppText>
        </View>
      </View>
      <AppText textRole="footnote" color={colors.foregroundSecondary}>
        {summary.rationale}
      </AppText>
      <Button
        label={action.label}
        tone={status.kind === 'done' ? 'secondary' : 'primary'}
        icon={action.icon}
        onPress={open}
        testID="puzzle-set-start"
      />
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
  header: { flexDirection: 'row', alignItems: 'center', gap: space(3) },
  titleColumn: { flex: 1, minWidth: 0 },
});

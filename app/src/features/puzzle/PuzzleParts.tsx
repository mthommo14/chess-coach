import * as WebBrowser from 'expo-web-browser';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import type { Puzzle, PuzzleSet } from '@/api/types';
import { PieceGlyph } from '@/features/board/Board';
import { haptics } from '@/lib/haptics';
import { useTimes } from '@/lib/useTimes';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import type { IconName } from '@/ui/icons';

import { formatLine, gameHeading, gameLink } from './moveText';
import { isFinished, isFirstTry, type PuzzleState } from './puzzleMachine';
import { joinWords, puzzlePrompt, puzzleSourceLabel, summarise, type SetProgress } from './setProgress';

// The pieces of a puzzle on the Practice board: the prompt above the board, the status and the
// Hint, Solution and Skip buttons under it, the result once it is over, and the set's summary.

export const LEAD_IN_DELAY_MS = 700;
export const REPLY_DELAY_MS = 450;
export const REVEAL_STEP_MS = 700;
export const REPLAY_STEP_MS = 800;

export type Feedback = { readonly kind: 'correct' | 'wrong' | 'hint'; readonly key: number } | null;

/** The side to move and what to find, with where the puzzle comes from. */
export function PuzzlePrompt(props: { readonly puzzle: Puzzle; readonly place: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.promptBlock}>
      <View style={styles.promptRow}>
        <SideBadge color={props.puzzle.orientation} />
        <AppText textRole="headline" weight="semibold" style={styles.flex} testID="puzzle-prompt">
          {puzzlePrompt(props.puzzle)}
        </AppText>
      </View>
      <AppText textRole="footnote" color={colors.foregroundMuted} numberOfLines={1} style={styles.source}>
        {props.place} · {puzzleSourceLabel(props.puzzle)}
      </AppText>
    </View>
  );
}

/** A small king of the side to move. */
export function SideBadge({ color }: { readonly color: 'white' | 'black' }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.sideBadge, { backgroundColor: colors.groupedCard }]}>
      <PieceGlyph code={color === 'white' ? 'wK' : 'bK'} size={22} />
    </View>
  );
}

/** The status line and the Hint, Solution and Skip buttons while a puzzle is being solved. */
export function PuzzleTools(props: {
  readonly state: PuzzleState;
  readonly feedback: Feedback;
  readonly onHint: () => void;
  readonly onReveal: () => void;
  readonly onSkip: () => void;
}) {
  const { colors } = useTheme();
  const { state } = props;
  const busy = state.phase === 'intro' || state.phase === 'replying' || state.phase === 'revealing';
  return (
    <>
      <StatusLine state={state} feedback={props.feedback} />
      <View style={[styles.toolbar, { borderColor: colors.border, backgroundColor: colors.card }]}>
        <ToolbarButton icon="lightbulb" label="Hint" disabled={state.phase !== 'solving'} testID="puzzle-hint" onPress={props.onHint} />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <ToolbarButton
          icon="eye"
          label="Solution"
          disabled={state.phase !== 'solving' && state.phase !== 'replying'}
          testID="puzzle-reveal"
          onPress={props.onReveal}
        />
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <ToolbarButton icon="forward" label="Skip" disabled={busy && state.phase !== 'intro'} testID="puzzle-skip" onPress={props.onSkip} />
      </View>
    </>
  );
}

export { isFinished };

function StatusLine({ state, feedback }: { readonly state: PuzzleState; readonly feedback: Feedback }) {
  const { colors } = useTheme();
  let text = '';
  let color = colors.foregroundMuted;
  if (state.phase === 'intro') text = 'Watch the last move.';
  else if (state.phase === 'revealing') text = 'Playing the solution.';
  else if (feedback?.kind === 'wrong') {
    text = 'Not the move. Try again.';
    color = colors.dangerForeground;
  } else if (state.phase === 'replying') {
    text = 'Good move. Keep going.';
    color = colors.successForeground;
  } else if (state.hintSquare) text = 'The highlighted piece is the one to move.';
  else text = state.puzzle.kind === 'tactic' && state.ply > 0 ? 'Your move again.' : 'Your move.';
  return (
    <Animated.View key={`${text}-${feedback?.key ?? 0}`} entering={FadeIn.duration(160)} style={styles.status}>
      <AppText textRole="footnote" weight="medium" color={color} testID="puzzle-status" style={styles.center}>
        {text}
      </AppText>
    </Animated.View>
  );
}

function ToolbarButton(props: {
  readonly icon: IconName;
  readonly label: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
  readonly testID: string;
}) {
  const { colors } = useTheme();
  const color = props.disabled ? colors.iconSubtle : colors.icon;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      testID={props.testID}
      style={({ pressed }) => [styles.toolbarButton, pressed && { backgroundColor: colors.groupedCard }]}
    >
      <Icon name={props.icon} size={20} color={color} />
      <AppText textRole="label" weight="medium" color={props.disabled ? colors.foregroundMuted : colors.foreground}>
        {props.label}
      </AppText>
    </Pressable>
  );
}

/** Chess.com's label for a move that lost `loss` expected points, the words the player sees in its reviews. */
export function moveLabel(loss: number): string {
  if (loss >= 0.2) return 'a blunder';
  if (loss >= 0.1) return 'a mistake';
  if (loss >= 0.05) return 'an inaccuracy';
  return 'a small slip';
}

/** The line under the board once a puzzle is over: what he played in the game, numbered. */
export function playedLine(puzzle: Puzzle): string | null {
  if (puzzle.played) return `You played ${formatLine(puzzle.fen, [puzzle.played])} here, ${moveLabel(puzzle.played.loss)}.`;
  if (puzzle.flavour === 'refute_mine' && puzzle.lead_in && puzzle.fen_before_lead_in) {
    return `You played ${formatLine(puzzle.fen_before_lead_in, [puzzle.lead_in])}, which allowed this.`;
  }
  return null;
}

export function ResultPanel(props: {
  readonly state: PuzzleState;
  readonly isLast: boolean;
  readonly replaying: boolean;
  readonly onReplay: () => void;
  readonly onResetReplay: () => void;
  readonly onNext: () => void;
  /** Only on a phone, where the chat is not beside the board. */
  readonly onAskCoach: (() => void) | null;
}) {
  const { colors } = useTheme();
  const times = useTimes();
  const { state } = props;
  const { puzzle } = state;
  const firstTry = isFirstTry(state);
  const verdict =
    state.phase === 'solved'
      ? firstTry
        ? { text: 'Solved first try', icon: 'checkmark' as const, color: colors.successForeground, background: colors.success }
        : { text: 'Solved', icon: 'checkmark' as const, color: colors.successForeground, background: colors.success }
      : state.phase === 'failed'
        ? { text: 'Failed', icon: 'xmark' as const, color: colors.dangerForeground, background: colors.danger }
        : { text: 'Skipped', icon: 'forward' as const, color: colors.foregroundSecondary, background: colors.groupedCard };
  const detail = [
    state.mistakes > 0 ? `${state.mistakes} ${state.mistakes === 1 ? 'mistake' : 'mistakes'}` : null,
    state.hints > 0 ? `${state.hints} ${state.hints === 1 ? 'hint' : 'hints'}` : null,
    state.revealed ? 'solution shown' : null,
  ].filter(Boolean);
  const game = puzzle.game;
  const link = game && gameLink(game);
  const answer =
    puzzle.kind === 'tactic'
      ? `Solution: ${formatLine(puzzle.fen, puzzle.solution)}`
      : puzzle.acceptable.length > 1
        ? `Moves that count: ${puzzle.acceptable.map((move) => move.san).join(', ')}`
        : null;
  const played = playedLine(puzzle);
  const canPlayOut = puzzle.kind === 'safe_move' && puzzle.played !== null && puzzle.refutation.length > 0;

  return (
    <Animated.View entering={FadeIn.duration(220)} style={styles.result} testID={`puzzle-result-${state.phase}`}>
      <View style={styles.verdictRow}>
        <View style={[styles.verdictBadge, { backgroundColor: verdict.background }]}>
          <Icon name={verdict.icon} size={14} color={verdict.color} weight="semibold" />
          <AppText textRole="footnote" weight="semibold" color={verdict.color}>
            {verdict.text}
          </AppText>
        </View>
        {detail.length > 0 ? (
          <AppText textRole="label" color={colors.foregroundMuted}>
            {detail.join(' · ')}
          </AppText>
        ) : null}
      </View>

      <View style={styles.actions}>
        <Button
          label={props.isLast ? 'See summary' : 'Next puzzle'}
          icon="arrowRight"
          tone="primary"
          onPress={() => {
            haptics.selection();
            props.onNext();
          }}
          testID="puzzle-next"
        />
        {props.onAskCoach ? (
          <Button label="Ask the coach" icon="bubble" tone="secondary" onPress={props.onAskCoach} testID="puzzle-ask-coach" />
        ) : null}
      </View>

      <View style={styles.section}>
        <AppText textRole="body" testID="puzzle-explanation">
          {puzzle.explanation}
        </AppText>
        {answer ? (
          <AppText textRole="footnote" color={colors.foregroundSecondary}>
            {answer}
          </AppText>
        ) : null}
        {puzzle.cluster ? (
          <AppText textRole="footnote" color={colors.foregroundSecondary}>
            Part of your weakness: {puzzle.cluster.title}
          </AppText>
        ) : null}
      </View>

      {game ? (
        <View style={[styles.section, styles.divided, { borderTopColor: colors.border }]}>
          <AppText textRole="footnote" weight="semibold">
            {gameHeading(game)}
          </AppText>
          <AppText textRole="footnote" color={colors.foregroundSecondary}>
            {times.formatDateTime(game.ended_at)} {times.zoneLabel} · you had {game.my_color === 'white' ? 'White' : 'Black'}
          </AppText>
          {played ? <AppText textRole="footnote">{played}</AppText> : null}
          {canPlayOut ? (
            <>
              <Button
                label={props.replaying ? 'Back to the position' : `Play out ${puzzle.played!.san}`}
                icon={props.replaying ? 'retry' : 'eye'}
                size="compact"
                onPress={props.replaying ? props.onResetReplay : props.onReplay}
                testID="puzzle-show-refutation"
              />
              <AppText textRole="caption" color={colors.foregroundMuted}>
                {formatLine(puzzle.fen, [puzzle.played!, ...puzzle.refutation])}
              </AppText>
            </>
          ) : null}
          {link ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => {
                haptics.selection();
                if (Platform.OS === 'web') void Linking.openURL(link.url);
                else void WebBrowser.openBrowserAsync(link.url);
              }}
              hitSlop={{ top: 13, bottom: 13, left: 6, right: 6 }}
              style={styles.link}
            >
              <AppText textRole="footnote" weight="medium" color={colors.primaryText}>
                {link.label}
              </AppText>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </Animated.View>
  );
}

export function SetSummary(props: {
  readonly set: PuzzleSet;
  readonly progress: SetProgress;
  readonly busy: boolean;
  readonly onTellCoach: () => void;
  readonly onPlayAgain: () => void;
}) {
  const { colors } = useTheme();
  const counts = summarise(props.set.puzzles, props.progress);
  const played = counts.total - counts.earlier;
  // Played somewhere this device has no record of: the backend's own counts are all there is.
  const elsewhere = played === 0;
  const score = elsewhere
    ? `${props.set.solved_first_try} of ${props.set.count} first try`
    : `${counts.firstTry} of ${played} first try`;
  const rest = elsewhere ? ['played on another device'] : [
    counts.solvedWithHelp > 0 ? `${counts.solvedWithHelp} solved with help` : null,
    counts.failed > 0 ? `${counts.failed} failed` : null,
    counts.skipped > 0 ? `${counts.skipped} skipped` : null,
    counts.earlier > 0 ? `${counts.earlier} done before on another device` : null,
  ].filter((part): part is string => part !== null);
  return (
    <Animated.View entering={FadeIn.duration(220)} style={styles.summary} testID="set-summary">
      <View style={styles.summaryHeader}>
        <AppText textRole="largeTitle" weight="bold" tabular testID="summary-score">
          {score}
        </AppText>
        {rest.length > 0 ? (
          <AppText textRole="body" color={colors.foregroundSecondary}>
            {capitalise(joinWords(rest))}.
          </AppText>
        ) : null}
      </View>
      <View style={styles.summaryActions}>
        <Button
          label="Tell the coach"
          icon="bubble"
          tone="primary"
          fullWidth
          disabled={props.busy}
          onPress={props.onTellCoach}
          testID="tell-coach"
        />
        <Button label="Play the set again" icon="retry" tone="secondary" fullWidth onPress={props.onPlayAgain} />
      </View>
    </Animated.View>
  );
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const styles = StyleSheet.create({
  summary: { gap: space(6), paddingTop: space(2) },
  summaryHeader: { gap: space(1.5) },
  summaryActions: { gap: space(2) },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  promptBlock: { gap: 2 },
  promptRow: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  sideBadge: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  source: { paddingLeft: 28 + space(2) },
  status: { minHeight: 19, alignItems: 'center' },
  toolbar: { flexDirection: 'row', borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  toolbarButton: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: space(2) },
  divider: { width: StyleSheet.hairlineWidth, marginVertical: space(2) },
  result: { gap: space(3) },
  verdictRow: { flexDirection: 'row', alignItems: 'center', gap: space(2), flexWrap: 'wrap' },
  verdictBadge: { flexDirection: 'row', alignItems: 'center', gap: space(1.5), borderRadius: 999, paddingHorizontal: space(3), paddingVertical: space(1.5) },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2) },
  section: { gap: space(2) },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space(3) },
  link: { alignSelf: 'flex-start' },
});

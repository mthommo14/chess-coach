import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Board } from '@/features/board/Board';
import type { TranscriptItem } from '@/features/chat/chatReducer';
import { useChat } from '@/features/chat/ChatProvider';
import { formatLine } from '@/features/puzzle/moveText';
import { puzzleReducer, type PlayedMove } from '@/features/puzzle/puzzleMachine';
import {
  LEAD_IN_DELAY_MS,
  PuzzlePrompt,
  PuzzleTools,
  REPLAY_STEP_MS,
  REPLY_DELAY_MS,
  ResultPanel,
  REVEAL_STEP_MS,
  SetSummary,
  SideBadge,
  type Feedback,
} from '@/features/puzzle/PuzzleParts';
import { haptics } from '@/lib/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/typography';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/Button';
import { IconButton } from '@/ui/IconButton';

import {
  canMove,
  canReset,
  findSolved,
  replayBoard,
  replayLine,
  showsEventMarks,
  shownFen,
  shownLastMove,
  shownNote,
  type PracticeState,
} from './practiceModel';
import { usePractice } from './PracticeProvider';

const PAD = 12;
const MAX_BOARD = 560;
const LINE_STEP_MS = 1000;
const BAR_HEIGHT = 44;
const GAP = space(2);

export interface PracticePaneProps {
  readonly width: number;
  readonly height: number;
  /** Timers that play moves out wait while the pane is not on screen. */
  readonly visible: boolean;
  readonly bottomInset: number;
  /** On a phone, opens the chat; null when the chat is already beside the board. */
  readonly onAskCoach: (() => void) | null;
}

/**
 * Room the parts above and below the board need: two lines of prompt, the bar, and a puzzle's status
 * and buttons. Every use reserves the same room, so the board keeps its size from one to the next;
 * anything longer scrolls under the bar.
 */
const CHROME = 60 + BAR_HEIGHT + 88 + GAP * 3 + PAD;

/** The Practice pane: one board and what it is doing now. */
export function PracticePane(props: PracticePaneProps) {
  const { colors } = useTheme();
  const practice = usePractice();
  const { state } = practice;
  const { activity } = state;
  const session = activity.kind === 'puzzle' ? activity.session : null;
  const puzzle = session?.puzzle ?? null;
  const [feedback, setFeedback] = useState<{ readonly activityId: string; readonly value: Feedback }>({
    activityId: activity.id,
    value: null,
  });
  const shownFeedback = feedback.activityId === activity.id ? feedback.value : null;

  usePuzzleClock(practice, props.visible);
  useLineAutoplay(practice, props.visible);
  useArrowKeys(practice, props.visible);

  const boardSize =
    Math.floor(Math.min(props.width - PAD * 2, props.height - CHROME - props.bottomInset, MAX_BOARD) / 8) * 8;
  const columnWidth = Math.min(props.width - PAD * 2, MAX_BOARD);

  const replay = session ? replayBoard(session) : null;
  const atLive = state.cursor === state.moves.length;
  const onMove = (uci: string) => {
    if (puzzle?.phase === 'solving') {
      const next = puzzleReducer(puzzle, { type: 'move', uci, now: Date.now() });
      if (next.wrongCount > puzzle.wrongCount) {
        haptics.error();
        setFeedback({ activityId: activity.id, value: { kind: 'wrong', key: next.wrongCount } });
      } else if (next.phase === 'replying') {
        haptics.selection();
        setFeedback({ activityId: activity.id, value: { kind: 'correct', key: next.ply } });
      } else {
        setFeedback({ activityId: activity.id, value: null });
      }
    } else if (activity.kind === 'find_move' && state.cursor === 0 && !findSolved(state)) {
      const right = activity.event.answers.some((answer) => answer.uci === uci);
      if (right) haptics.success();
      else haptics.error();
    }
    practice.move(uci);
  };

  if (boardSize <= 0) return <View style={[styles.root, { backgroundColor: colors.screen }]} />;

  return (
    <View style={[styles.root, { backgroundColor: colors.screen }]} testID="practice-pane">
      {session ? <ProgressBar done={Math.min(session.index, session.set.puzzles.length)} total={session.set.puzzles.length} /> : null}
      <View style={[styles.column, { width: columnWidth }]}>
        <View style={styles.top}>
          <TopBlock state={state} onClose={practice.clear} />
        </View>
        <View style={styles.boardWrap}>
          <Board
            fen={replay?.fen ?? shownFen(state)}
            orientation={state.orientation}
            size={boardSize}
            lastMove={replay ? replay.lastMove : shownLastMove(state)}
            hintSquare={puzzle && atLive ? puzzle.hintSquare : null}
            interactive={!replay && canMove(state)}
            onMove={onMove}
            shakeKey={puzzle?.wrongCount ?? 0}
            arrows={showsEventMarks(state) && 'event' in activity ? activity.event.arrows : undefined}
            highlights={showsEventMarks(state) && 'event' in activity ? activity.event.highlights : undefined}
            testID="board"
          />
        </View>
        <BoardBar state={state} disabled={replay !== null} />
      </View>
      <ScrollView
        style={styles.details}
        contentContainerStyle={[styles.detailsContent, { width: columnWidth, paddingBottom: PAD + props.bottomInset }]}
        showsVerticalScrollIndicator={false}
        testID="practice-details"
      >
        <Details state={state} feedback={shownFeedback} setFeedback={(value) => setFeedback({ activityId: activity.id, value })} onAskCoach={props.onAskCoach} />
      </ScrollView>
    </View>
  );
}

// ---------- above the board ----------

function TopBlock(props: { readonly state: PracticeState; readonly onClose: () => void }) {
  const { colors } = useTheme();
  const { activity } = props.state;
  const close = (label: string) => (
    <IconButton icon="xmark" accessibilityLabel={label} size={32} iconSize={17} color={colors.iconMuted} onPress={props.onClose} testID="practice-close" />
  );
  if (activity.kind === 'puzzle') {
    const { session } = activity;
    const total = session.set.puzzles.length;
    if (!session.puzzle) {
      return (
        <View style={styles.topRow}>
          <AppText textRole="headline" weight="semibold" style={styles.flex} numberOfLines={2}>
            {session.set.title}
          </AppText>
          {close('Leave the set')}
        </View>
      );
    }
    return (
      <View style={styles.topRow}>
        <View style={styles.flex}>
          <PuzzlePrompt puzzle={session.puzzle.puzzle} place={`${session.index + 1} of ${total}`} />
        </View>
        {close('Leave the set')}
      </View>
    );
  }
  if (activity.kind === 'find_move') {
    const side = activity.event.fen.split(' ')[1] === 'b' ? 'Black' : 'White';
    return (
      <View style={styles.topRow}>
        <View style={[styles.flex, styles.promptBlock]}>
          <View style={styles.promptRow}>
            <SideBadge color={side === 'White' ? 'white' : 'black'} />
            <AppText textRole="headline" weight="semibold" style={styles.flex} testID="find-prompt">
              {side} to move. {activity.event.prompt}
            </AppText>
          </View>
          <AppText textRole="footnote" color={colors.foregroundMuted} numberOfLines={2} style={styles.source}>
            {activity.event.caption}
          </AppText>
        </View>
        {close('Clear the board')}
      </View>
    );
  }
  if (activity.kind === 'position' || activity.kind === 'line') {
    return (
      <View style={styles.topRow}>
        <View style={styles.flex}>
          <AppText textRole="caption" weight="semibold" color={colors.foregroundMuted}>
            {activity.kind === 'line' ? 'A line from the coach' : 'From the coach'}
          </AppText>
          <AppText textRole="body" numberOfLines={3} testID="coach-caption">
            {activity.event.caption}
          </AppText>
        </View>
        {close('Clear the board')}
      </View>
    );
  }
  return (
    <View style={styles.topRow}>
      <View style={styles.flex}>
        <AppText textRole="headline" weight="semibold">
          Your board
        </AppText>
        <AppText textRole="footnote" color={colors.foregroundMuted} numberOfLines={2}>
          Move either side. The coach sees this board when you send a message.
        </AppText>
      </View>
    </View>
  );
}

// ---------- the bar under the board ----------

function moveName(state: PracticeState, ply: number): string {
  if (ply === 0) return 'Start';
  const move = state.moves[ply - 1]!;
  const before = ply === 1 ? state.start : state.moves[ply - 2]!.fen;
  return formatLine(before, [move]);
}

/** Back, forward, reset and flip, with the move on screen between them. */
function BoardBar(props: { readonly state: PracticeState; readonly disabled: boolean }) {
  const { colors } = useTheme();
  const { dispatch } = usePractice();
  const { state } = props;
  const length = state.moves.length;
  const label = length === 0 ? '' : state.cursor === 0 ? 'Start' : moveName(state, state.cursor);
  return (
    <View style={styles.bar} testID="board-bar">
      <IconButton
        icon="chevronLeft"
        accessibilityLabel="Back one move"
        size={44}
        iconSize={20}
        disabled={props.disabled || state.cursor === 0}
        onPress={() => dispatch({ type: 'step', delta: -1 })}
        testID="board-back"
      />
      <IconButton
        icon="chevronRight"
        accessibilityLabel="Forward one move"
        size={44}
        iconSize={20}
        disabled={props.disabled || state.cursor >= length}
        onPress={() => dispatch({ type: 'step', delta: 1 })}
        testID="board-forward"
      />
      <View style={styles.barLabel}>
        <AppText textRole="footnote" weight="medium" color={colors.foregroundSecondary} tabular numberOfLines={1} testID="board-move">
          {label}
          {length > 0 && state.cursor < length ? (
            <AppText textRole="footnote" color={colors.foregroundMuted}>{`  ${state.cursor} of ${length}`}</AppText>
          ) : null}
        </AppText>
      </View>
      <IconButton
        icon="reset"
        accessibilityLabel="Reset the board"
        size={44}
        iconSize={20}
        disabled={props.disabled || !canReset(state)}
        onPress={() => {
          haptics.selection();
          dispatch({ type: 'reset' });
        }}
        testID="board-reset"
      />
      <IconButton
        icon="flip"
        accessibilityLabel="Flip the board"
        size={44}
        iconSize={20}
        onPress={() => {
          haptics.selection();
          dispatch({ type: 'flip' });
        }}
        testID="board-flip"
      />
    </View>
  );
}

// ---------- under the board ----------

function Details(props: {
  readonly state: PracticeState;
  readonly feedback: Feedback;
  readonly setFeedback: (value: Feedback) => void;
  readonly onAskCoach: (() => void) | null;
}) {
  const practice = usePractice();
  const { colors } = useTheme();
  const { state } = props;
  const { activity } = state;

  if (practice.setLoad) return <SetLoading />;

  if (activity.kind === 'puzzle') {
    const { session } = activity;
    if (!session.puzzle) {
      return (
        <SetSummary
          set={session.set}
          progress={session.progress}
          busy={practice.chatBusy}
          onTellCoach={() => {
            haptics.selection();
            practice.tellCoach();
            props.onAskCoach?.();
          }}
          onPlayAgain={practice.playAgain}
        />
      );
    }
    const { puzzle } = session;
    if (puzzle.phase === 'solved' || puzzle.phase === 'failed' || puzzle.phase === 'skipped') {
      return (
        <ResultPanel
          state={puzzle}
          isLast={session.index === session.set.puzzles.length - 1}
          replaying={session.replay !== null}
          onReplay={() => {
            haptics.selection();
            practice.dispatch({ type: 'replay', on: true });
          }}
          onResetReplay={() => practice.dispatch({ type: 'replay', on: false })}
          onNext={practice.nextPuzzle}
          onAskCoach={props.onAskCoach}
        />
      );
    }
    return (
      <PuzzleTools
        state={puzzle}
        feedback={props.feedback}
        onHint={() => {
          haptics.selection();
          practice.puzzle({ type: 'hint' });
          props.setFeedback({ kind: 'hint', key: Date.now() });
        }}
        onReveal={() => {
          haptics.light();
          props.setFeedback(null);
          practice.puzzle({ type: 'reveal', now: Date.now() });
        }}
        onSkip={() => {
          haptics.selection();
          practice.puzzle({ type: 'skip', now: Date.now() });
        }}
      />
    );
  }

  return (
    <View style={styles.section}>
      {activity.kind === 'find_move' ? <FindVerdict state={state} onOpenChat={props.onAskCoach} /> : null}
      {activity.kind === 'line' ? <LineNote state={state} /> : null}
      {state.moves.length > (activity.kind === 'find_move' ? 1 : 0) ? <MoveList state={state} /> : null}
      {state.suspended ? (
        <Button
          label={`Back to ${state.suspended.set.title}, ${Math.min(state.suspended.index + 1, state.suspended.set.puzzles.length)} of ${state.suspended.set.puzzles.length}`}
          icon="arrowRight"
          tone="secondary"
          onPress={practice.resumeSet}
          testID="practice-resume-set"
        />
      ) : null}
      {(activity.kind === 'position' || activity.kind === 'line') && state.moves.some((move) => move.by === 'me') ? (
        <AppText textRole="footnote" color={colors.foregroundMuted}>
          The coach sees the moves you play here when you send a message.
        </AppText>
      ) : null}
    </View>
  );
}

function FindVerdict({ state, onOpenChat }: { readonly state: PracticeState; readonly onOpenChat: (() => void) | null }) {
  const { colors } = useTheme();
  const practice = usePractice();
  const chat = useChat();
  if (state.activity.kind !== 'find_move') return null;
  const { tries, event } = state.activity;
  const last = tries[tries.length - 1];
  if (!last) {
    return (
      <AppText textRole="footnote" weight="medium" color={colors.foregroundMuted} style={styles.center} testID="find-status">
        Your move. The coach sees your answer as soon as you play it.
      </AppText>
    );
  }
  const move = formatLine(event.fen, [last]);
  const solved = tries.some((attempt) => attempt.correct);
  const waiting = state.pendingAnswer !== null;
  return (
    <Animated.View key={tries.length} entering={FadeIn.duration(160)} style={styles.verdict}>
      <AppText
        textRole="body"
        weight="semibold"
        color={last.correct ? colors.successForeground : colors.dangerForeground}
        testID="find-verdict"
      >
        {last.correct ? `${move} is right.` : `${move} is not it.`}
      </AppText>
      {waiting ? (
        <AppText textRole="footnote" color={colors.foregroundMuted}>
          It goes to the coach when the reply in progress ends.
        </AppText>
      ) : null}
      {!solved ? (
        <View style={styles.actions}>
          <Button
            label="Try again"
            icon="reset"
            tone="primary"
            size="compact"
            onPress={() => {
              haptics.selection();
              practice.dispatch({ type: 'reset' });
            }}
            testID="find-try-again"
          />
        </View>
      ) : null}
      {onOpenChat ? <CoachAnswerPreview items={chat.state.items} onOpen={onOpenChat} /> : null}
    </Animated.View>
  );
}

/**
 * On a phone the chat is not beside the board, so the coach's reply to his last answer shows here,
 * and tapping it opens the chat.
 */
function CoachAnswerPreview(props: { readonly items: readonly TranscriptItem[]; readonly onOpen: () => void }) {
  const { colors } = useTheme();
  const answerAt = props.items.findLastIndex((item) => item.kind === 'user' && Boolean(item.answer));
  const reply = answerAt === -1 ? undefined : props.items[answerAt + 1];
  if (!reply || reply.kind !== 'assistant') return null;
  const text = plainText(reply.parts.map((part) => (part.kind === 'text' ? part.text : '')).join(' '));
  if (!text) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`The coach: ${text}. Opens the chat.`}
      onPress={props.onOpen}
      style={({ pressed }) => [styles.preview, { borderColor: colors.border, backgroundColor: pressed ? colors.groupedCard : colors.cardAlt }]}
      testID="coach-answer-preview"
    >
      <AppText textRole="footnote" numberOfLines={4}>
        {text}
      </AppText>
      <AppText textRole="label" weight="medium" color={colors.primaryText}>
        {reply.status === 'streaming' ? 'The coach is writing' : 'Open the chat'}
      </AppText>
    </Pressable>
  );
}

/** Reply text without its Markdown marks, for a short preview. */
function plainText(markdown: string): string {
  return markdown.replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();
}

function LineNote({ state }: { readonly state: PracticeState }) {
  const { colors } = useTheme();
  const note = shownNote(state);
  const coachMoves = state.moves.filter((move) => move.by === 'coach').length;
  if (state.autoplay) {
    return (
      <AppText textRole="footnote" weight="medium" color={colors.foregroundMuted} testID="line-status">
        Playing the line.
      </AppText>
    );
  }
  if (!note) {
    return state.cursor === 0 && coachMoves > 0 ? (
      <AppText textRole="footnote" color={colors.foregroundMuted} testID="line-status">
        Step through the line, or play a different move to see what happens.
      </AppText>
    ) : null;
  }
  return (
    <Animated.View key={state.cursor} entering={FadeIn.duration(160)}>
      <AppText textRole="body" testID="line-note">
        {note}
      </AppText>
    </Animated.View>
  );
}

/** Every move on the board, numbered; tap one to see the position after it. */
function MoveList({ state }: { readonly state: PracticeState }) {
  const { colors } = useTheme();
  const { dispatch } = usePractice();
  return (
    <View style={styles.moveList} accessibilityLabel="Moves on the board" testID="move-list">
      {state.moves.map((move: PlayedMove, index) => {
        const before = index === 0 ? state.start : state.moves[index - 1]!.fen;
        const white = before.split(' ')[1] !== 'b';
        const number = before.split(' ')[5] ?? '1';
        const label = white ? `${number}.${move.san}` : index === 0 ? `${number}...${move.san}` : move.san;
        const current = index + 1 === state.cursor;
        return (
          <Pressable
            key={`${index}-${move.uci}`}
            accessibilityRole="button"
            accessibilityLabel={`Go to ${label}${move.by === 'me' ? ', your move' : ''}`}
            accessibilityState={{ selected: current }}
            onPress={() => dispatch({ type: 'go', ply: index + 1 })}
            hitSlop={{ top: 6, bottom: 6 }}
            style={({ pressed }) => [styles.moveToken, current && { backgroundColor: colors.groupedCard }, pressed && styles.pressed]}
          >
            <AppText
              textRole="footnote"
              weight={current ? 'semibold' : 'regular'}
              color={current ? colors.foreground : colors.foregroundSecondary}
              tabular
            >
              {label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

function SetLoading() {
  const { colors } = useTheme();
  const practice = usePractice();
  const load = practice.setLoad!;
  if (load.status === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.iconMuted} />
        <AppText textRole="footnote" color={colors.foregroundMuted}>
          Opening the set
        </AppText>
      </View>
    );
  }
  return (
    <View style={styles.section}>
      <AppText textRole="headline" weight="semibold">
        Couldn&apos;t open this set
      </AppText>
      <AppText textRole="footnote" color={colors.foregroundSecondary}>
        {load.message}
      </AppText>
      <View style={styles.actions}>
        {load.missing ? (
          <Button label="Back to your board" tone="primary" onPress={practice.clear} />
        ) : (
          <Button label="Try again" icon="retry" tone="primary" onPress={() => practice.openSet(load.setId)} />
        )}
      </View>
    </View>
  );
}

function ProgressBar({ done, total }: { readonly done: number; readonly total: number }) {
  const { colors } = useTheme();
  const fraction = total > 0 ? done / total : 0;
  return (
    <View style={[styles.progressTrack, { backgroundColor: colors.border }]} accessible accessibilityLabel={`${done} of ${total} puzzles done`}>
      <View style={[styles.progressFill, { width: `${fraction * 100}%`, backgroundColor: colors.primary }]} />
    </View>
  );
}

// ---------- timers ----------

/** Plays a puzzle's lead-in, the opponent's replies, a shown solution and "Play out" on timers. */
function usePuzzleClock(practice: ReturnType<typeof usePractice>, visible: boolean) {
  const { state, puzzle: run, dispatch } = practice;
  const session = state.activity.kind === 'puzzle' ? state.activity.session : null;
  const phase = session?.puzzle?.phase;
  const queue = session?.puzzle?.queue;
  useEffect(() => {
    if (!visible || !phase) return undefined;
    if (phase === 'intro') {
      const timer = setTimeout(() => run({ type: 'lead_in_played', now: Date.now() }), LEAD_IN_DELAY_MS);
      return () => clearTimeout(timer);
    }
    if (phase === 'replying' || phase === 'revealing') {
      const timer = setTimeout(() => run({ type: 'auto_move_played', now: Date.now() }), phase === 'replying' ? REPLY_DELAY_MS : REVEAL_STEP_MS);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [visible, phase, queue, run]);

  const replay = session?.replay ?? null;
  const replayTotal = session ? replayLine(session).length : 0;
  useEffect(() => {
    if (!visible || replay === null || replay >= replayTotal) return undefined;
    const timer = setTimeout(() => dispatch({ type: 'replay_step' }), replay === 0 ? 400 : REPLAY_STEP_MS);
    return () => clearTimeout(timer);
  }, [visible, replay, replayTotal, dispatch]);
}

/** Steps through a coach's line, one move a second, while the pane is on screen. */
function useLineAutoplay(practice: ReturnType<typeof usePractice>, visible: boolean) {
  const { state, dispatch } = practice;
  const { autoplay, cursor } = state;
  useEffect(() => {
    if (!visible || !autoplay) return undefined;
    const timer = setTimeout(() => dispatch({ type: 'autoplay_step' }), cursor === 0 ? 700 : LINE_STEP_MS);
    return () => clearTimeout(timer);
  }, [visible, autoplay, cursor, dispatch]);
}

/** On a computer, the left and right arrow keys step through the moves, as on chess sites. */
function useArrowKeys(practice: ReturnType<typeof usePractice>, visible: boolean) {
  const { dispatch } = practice;
  useEffect(() => {
    if (Platform.OS !== 'web' || !visible || typeof document === 'undefined') return undefined;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.key === 'ArrowLeft') dispatch({ type: 'step', delta: -1 });
      else if (event.key === 'ArrowRight') dispatch({ type: 'step', delta: 1 });
      else return;
      event.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible, dispatch]);
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center' },
  column: { paddingTop: PAD, gap: GAP },
  top: { minHeight: 40 },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space(2) },
  flex: { flex: 1, minWidth: 0 },
  promptBlock: { gap: 2 },
  promptRow: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  source: { paddingLeft: 28 + space(2) },
  boardWrap: { alignItems: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', height: BAR_HEIGHT, marginTop: -space(1) },
  barLabel: { flex: 1, alignItems: 'center', minWidth: 0, paddingHorizontal: space(1) },
  details: { flex: 1, alignSelf: 'stretch' },
  detailsContent: { alignSelf: 'center', gap: space(3), paddingTop: space(1) },
  section: { gap: space(3) },
  center: { textAlign: 'center' },
  verdict: { gap: space(1.5) },
  preview: { gap: space(1), padding: space(3), borderRadius: 14, borderWidth: 1, marginTop: space(1) },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2), marginTop: space(1) },
  moveList: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 2, rowGap: 2, marginHorizontal: -space(1.5) },
  moveToken: { paddingHorizontal: space(1.5), paddingVertical: 3, borderRadius: 7 },
  loading: { alignItems: 'center', gap: space(2), paddingTop: space(4) },
  progressTrack: { height: 3, alignSelf: 'stretch' },
  progressFill: { height: 3 },
  pressed: { opacity: 0.6 },
});

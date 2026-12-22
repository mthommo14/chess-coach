// The live Practice board on the desktop: the same state, rules and timers as the phone's Practice pane.
import { useState } from 'react';

import { usePractice } from '@/features/practice/PracticeProvider';
import { canMove, canReset, findSolved, replayBoard, replayLine, showsEventMarks, shownFen, shownLastMove } from '@/features/practice/practiceModel';
import { formatLine } from '@/features/puzzle/moveText';
import { playUci, puzzleReducer } from '@/features/puzzle/puzzleMachine';
import type { Feedback } from '@/features/puzzle/PuzzleParts';
import type { LastMove } from '@/features/puzzle/puzzleMachine';

import { DeskBoard } from './DeskBoard';
import { IconBtn, useDesk } from './ui';

/** What the board says about the last try, which belongs to one puzzle. */
export function usePuzzleFeedback() {
  const { state } = usePractice();
  const id = state.activity.id;
  const [feedback, setFeedback] = useState<{ readonly id: string; readonly value: Feedback }>({ id, value: null });
  return {
    feedback: feedback.id === id ? feedback.value : null,
    setFeedback: (value: Feedback) => setFeedback({ id, value }),
  };
}

export function PracticeBoard({ setFeedback, cameFrom = null }: {
  readonly setFeedback: (value: Feedback) => void;
  /** The move that led to the position the board starts from, when it is known. */
  readonly cameFrom?: LastMove | null;
}) {
  const practice = usePractice();
  const { board } = useDesk();
  const { state } = practice;
  const { activity } = state;
  const session = activity.kind === 'puzzle' ? activity.session : null;
  const puzzle = session?.puzzle ?? null;
  const replay = session ? replayBoard(session) : null;
  const marks = showsEventMarks(state) && 'event' in activity ? activity.event : null;

  const onMove = (uci: string) => {
    if (puzzle?.phase === 'solving') {
      const next = puzzleReducer(puzzle, { type: 'move', uci, now: Date.now() });
      if (next.wrongCount > puzzle.wrongCount) setFeedback({ kind: 'wrong', key: next.wrongCount });
      else setFeedback(next.phase === 'replying' ? { kind: 'correct', key: next.ply } : null);
    }
    practice.move(uci);
  };

  return (
    <DeskBoard
      fen={replay?.fen ?? shownFen(state)}
      orientation={state.orientation}
      size={board}
      lastMove={replay ? replay.lastMove : state.cursor === 0 ? cameFrom : shownLastMove(state)}
      interactive={!replay && canMove(state)}
      onMove={onMove}
      hintSquare={puzzle && state.cursor === state.moves.length ? puzzle.hintSquare : null}
      arrows={marks?.arrows}
      highlights={marks?.highlights}
      shakeKey={(puzzle?.wrongCount ?? 0) + (activity.kind === 'find_move' && !findSolved(state) ? activity.tries.length : 0)}
    />
  );
}

/** Reset, back, forward and flip. */
export function PracticeControls() {
  const { state, dispatch } = usePractice();
  const replaying = state.activity.kind === 'puzzle' && state.activity.session.replay !== null;
  return (
    <div className="controls">
      <IconBtn icon="start" label="Reset the board" disabled={replaying || !canReset(state)} onClick={() => dispatch({ type: 'reset' })} />
      <IconBtn icon="back" label="Back one move" disabled={replaying || state.cursor === 0} onClick={() => dispatch({ type: 'step', delta: -1 })} />
      <IconBtn icon="forward" label="Forward one move" disabled={replaying || state.cursor >= state.moves.length} onClick={() => dispatch({ type: 'step', delta: 1 })} />
      <IconBtn icon="flip" label="Flip the board" onClick={() => dispatch({ type: 'flip' })} />
    </div>
  );
}

/** The move on screen, for the line under the board. */
export function shownMoveName(state: ReturnType<typeof usePractice>['state']): string | null {
  const session = state.activity.kind === 'puzzle' ? state.activity.session : null;
  if (session?.puzzle && session.replay !== null) {
    // The line that punishes the move from the game is playing over the puzzle's own moves.
    const line = replayLine(session).slice(0, session.replay);
    const before = line.slice(0, -1).reduce((fen, move) => playUci(fen, move.uci)?.fen ?? fen, session.puzzle.puzzle.fen);
    return line.length > 0 ? formatLine(before, line.slice(-1)) : null;
  }
  if (state.moves.length === 0) return null;
  if (state.cursor === 0) return 'Start';
  const move = state.moves[state.cursor - 1]!;
  const before = state.cursor === 1 ? state.start : state.moves[state.cursor - 2]!.fen;
  return formatLine(before, [move]);
}

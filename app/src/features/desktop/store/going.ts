// What a board does by itself, and when: a demonstration, the moves up to a question, a lesson and a game that is played
// through. At most one of them goes on at a time. Pure.
import { holdFor, isLeading, playLead, playNext } from './layers';
import { isOver, runOn, shownFen } from './line';
import type { Board } from './model';
import { MOVE_MS, PACE, walkGoesOn, walkMove } from './walk';

/** How long a step of a demonstration waits for its score, over the time it is shown anyway. */
const SCORE_WAIT_MS = 1500;
/** Between two moves of a game that is played through. */
const RUN_MS = 1100;

export interface Going {
  /** Names the step on the board, so that a wait goes on when something else about the board changes. */
  readonly at: string;
  readonly ms: number;
  /** The next move, or what the server has next in the lesson. */
  readonly does: 'move' | 'next';
}

/** What comes next without a press, and after how long. Null while the board waits for the player. */
export function goingOf(board: Board, pace: keyof typeof PACE): Going | null {
  const { show, trial, line, runs } = board;
  if (show) {
    if (!show.playing) return null;
    const next = show.steps[show.at];
    const unscored = next !== undefined && next.cp === null && show.at < show.until && !isOver(next.fen);
    return { at: `show ${show.start} ${show.title} ${show.at}`, ms: holdFor(show) * PACE[pace] + (unscored ? SCORE_WAIT_MS : 0), does: 'move' };
  }
  if (trial) return isLeading(trial) ? { at: `lead ${trial.find?.id} ${trial.line.cursor}`, ms: MOVE_MS * PACE[pace], does: 'move' } : null;
  if (runs) return { at: `run ${line.cursor}`, ms: RUN_MS * PACE[pace], does: 'move' };
  const step = walkGoesOn(board, pace);
  // Two steps can say something about the same position, and each has its own time.
  const of = board.subject.kind === 'walk' ? board.subject.walk?.board.id : undefined;
  return step && { ...step, at: `lesson ${of} ${line.cursor} ${line.moves.length} ${shownFen(board)}` };
}

/** Its next move. */
export function goOnOne(board: Board): Board {
  if (board.show) return playNext(board);
  if (board.trial) return playLead(board);
  return board.runs ? runOn(board) : walkMove(board);
}

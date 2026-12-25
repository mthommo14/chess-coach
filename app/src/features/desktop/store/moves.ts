// What a move by the player means on the board it is made on. Pure. Nothing is ever locked: where a move is not an answer
// to anything it is tried out over the board, and one press takes it back.
import { isFinished } from '@/features/puzzle/puzzleMachine';

import { drillTurn } from '../drill';
import { tryMove } from './layers';
import type { Board } from './model';
import { isAgainst, isPlaying, mayPlay, playMove } from './play';
import { actOnPuzzle, aiMove, drillOf, drillTry, isMyAiMove, noteTry, sessionOf } from './subjects';
import { waitingOf, waitingTry } from './waiting';
import { phaseOf, walkTry } from './walk';

/** Whether the piece the player picks up can go anywhere. */
export function canMove(board: Board): boolean {
  if (board.show || board.trial) return true;
  const { subject, line } = board;
  const atEnd = line.cursor === line.moves.length;
  switch (subject.kind) {
    case 'play':
      // Looking back at an earlier move, a move is a trial.
      return !atEnd || mayPlay(board);
    case 'game':
      return subject.ready;
    case 'puzzles': {
      if (subject.waits) return subject.waits.tried === null;
      const puzzle = subject.session?.puzzle;
      if (!puzzle) return false;
      return puzzle.phase === 'solving' ? atEnd : isFinished(puzzle);
    }
    case 'lesson':
      return subject.branch !== null && (!subject.drill || (atEnd && drillTurn(subject.drill) !== 'opponent'));
    case 'walk': {
      const phase = phaseOf(board);
      return phase !== 'loading' && phase !== 'looking';
    }
    case 'ai':
      return subject.status !== null;
    case 'note':
      return true;
  }
}

/** Plays the player's move: in the game, as an answer, or as a trial that counts for nothing. */
export function move(board: Board, uci: string, now: number): Board {
  if (!canMove(board)) return board;
  if (board.trial || board.show) return tryMove(board, uci);
  const { subject, line } = board;
  const atEnd = line.cursor === line.moves.length;
  if (isPlaying(board) && atEnd) return playMove(board, uci, now);
  if (waitingOf(board)) return waitingTry(board, uci);
  if (sessionOf(board)?.puzzle?.phase === 'solving') return actOnPuzzle(board, { type: 'move', uci, now, weigh: true });
  if (phaseOf(board) === 'asking') return walkTry(board, uci);
  if (isMyAiMove(board)) return aiMove(board, uci);
  if (subject.kind === 'note' && subject.answer && atEnd) return noteTry(board, uci);
  const drill = drillOf(board);
  if (drill && drillTurn(drill) === 'you') return drillTry(board, uci);
  // The next move of a line that is being read is the next step of it.
  const reading = subject.kind === 'note' || (subject.kind === 'lesson' && !drill) || (isPlaying(board) && !isAgainst(board));
  if (reading && line.moves[line.cursor]?.uci === uci) return { ...board, line: { ...line, cursor: line.cursor + 1 } };
  return tryMove(board, uci);
}

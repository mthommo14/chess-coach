// What the stage takes from the board on show, besides what the store says of it already. Pure.
import type { AiGame, Color, MoveLabel } from '@/api/types';

import type { Evaluation } from '../drive/evaluation';
import { drillTurn } from '../drill';
import { goingOf } from '../store/going';
import { colorName, turnOf, type Board, type LibraryView, type Line } from '../store/model';
import { fenAt, shownLine } from '../store/line';
import { owesMove } from '../store/play';
import { conceals, controllerOf, isLoading, isPicture } from '../store/status';
import { aiSide, drillOf, sessionOf } from '../store/subjects';
import { sayMove } from '../format';

/** The moves under the board: those of whatever is on it. */
export function lineOn(board: Board): Line {
  const { show } = board;
  if (!show) return shownLine(board);
  return { start: show.start, moves: show.steps.map(({ uci, san, fen }) => ({ uci, san, fen, by: 'coach', note: null })), cursor: show.at };
}

/**
 * The moves that the player goes along by themselves. As long as they stay the same, another position of them is a step of
 * the player's; null while the board goes on by itself.
 */
export function courseOn(board: Board): object | null {
  if (goingOf(board, 'normal') !== null) return null;
  return board.show ? board.show.steps : shownLine(board).moves;
}

/**
 * What is drawn round the board. The whole frame says that the coach moves the pieces here at this moment: not while it has
 * stopped, and never on the one of two boards that is not meant, where it would look like the sign of the one that is.
 */
export function frameOf(board: Board, meant: boolean): 'both' | 'coach' | null {
  const who = controllerOf(board);
  if (who === 'coach') return meant && goingOf(board, 'normal') !== null ? who : null;
  return who === 'both' ? who : null;
}

/** The player's colour while the other side is about to move, so that a move can be lined up. */
export function aheadOf(board: Board, ai: AiGame | null): Color | null {
  const { subject, line, side, trial, show } = board;
  if (trial || show || line.cursor < line.moves.length) return null;
  switch (subject.kind) {
    case 'play':
      return owesMove(board) ? side : null;
    case 'puzzles':
      return sessionOf(board)?.puzzle?.phase === 'replying' ? side : null;
    case 'lesson': {
      const drill = drillOf(board);
      return drill && drillTurn(drill) === 'opponent' ? side : null;
    }
    case 'ai': {
      const mine = ai?.id === subject.id ? aiSide(ai) : null;
      return subject.status === 'playing' && mine !== null && turnOf(fenAt(line)) !== mine ? mine : null;
    }
    case 'game':
    case 'walk':
    case 'note':
      return null;
  }
}

/** What Stockfish called the last move of a game between AIs, once that game is over. Moves that lie over the game have no such word. */
export const labelOn = ({ line, show, trial }: Board, ai: AiGame | null): MoveLabel | null => (show || trial ? null : (ai?.moves[line.cursor - 1]?.label ?? null));

/** The first moves of Stockfish's lines, to be arrows. None beside a line that is shown, and none where what it thinks is kept from the player. */
export const bestOn = (board: Board, library: LibraryView | null, lines: Evaluation['lines']): readonly string[] =>
  board.show || isLoading(board) || conceals(board) || isPicture(board, library) ? [] : lines.flatMap(({ moves }) => moves[0]?.uci ?? []);

/** How often a move on this board was not the answer. It only ever grows, so each one sends its piece back. */
export const refusedOf = (board: Board): number =>
  board.subject.kind === 'note' ? board.subject.tries : (sessionOf(board)?.puzzle?.wrongCount ?? 0) + (drillOf(board)?.mistakes ?? 0);

/** Whether the puzzle on the board was solved, and not shown or skipped. */
export const solvedOf = (board: Board): boolean => sessionOf(board)?.puzzle?.phase === 'solved';

/** The move that led to the position on the board, for who does not see it: "Black, knight takes f7". */
export function saidOf(line: Line): string {
  const move = line.moves[line.cursor - 1];
  if (!move) return line.moves.length > 0 ? 'Before the first move' : '';
  const mover = turnOf(line.cursor === 1 ? line.start : line.moves[line.cursor - 2]!.fen);
  return `${colorName(mover)}, ${sayMove(move.san)}`;
}

/** "thinking for 12 s": something that takes time, and how long it has. */
export function lasting(says: string, seconds: number): string {
  if (seconds < 1) return says;
  return seconds < 60 ? `${says} for ${seconds} s` : `${says} for ${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

// A board of the player's own, alone or against Stockfish: whose move it is, Stockfish's answer, taking back, giving up
// and what the coach plays on it. Pure. A move made by a machine names the position it was thought out for, so one that
// comes late is dropped.
import type { BoardEvent, Color, PlayStart } from '@/api/types';
import { samePlace } from '@/features/puzzle/session';

import { endingOf, extend, fenAt, type Ending } from './line';
import { freeBoard, PLAY, START_FEN, turnOf, type Board, type PlaySubject } from './model';

const playOf = (board: Board): PlaySubject | null => (board.subject.kind === 'play' ? board.subject : null);

/** The position the game has reached, whatever the player is looking back at. */
export const playFen = (board: Board): string => fenAt({ ...board.line, cursor: board.line.moves.length });

/** What a game against Stockfish is called when nothing else says where it came from. */
export const AGAINST = 'Against Stockfish';

/** ", step 4", once it is known at which step Stockfish plays. */
export const opponentStep = ({ opponent }: Board): string => (typeof opponent === 'number' ? `, step ${opponent}` : '');

export const isPlaying = (board: Board): boolean => playOf(board) !== null;

/** Stockfish has the other side. */
export const isAgainst = (board: Board): boolean => isPlaying(board) && board.opponent !== null;

const atEnd = (board: Board) => board.line.cursor === board.line.moves.length;

export type PlayEnding = Ending | 'resigned';

export const playEnding = (board: Board): PlayEnding | null =>
  playOf(board)?.resigned ? 'resigned' : endingOf({ ...board.line, cursor: board.line.moves.length });

/** How a game against Stockfish came out for the player, or null while it goes on. */
export function resultOf(board: Board): 'won' | 'lost' | 'drew' | null {
  const ending = isAgainst(board) ? playEnding(board) : null;
  if (ending === null) return null;
  if (ending === 'resigned') return 'lost';
  return ending === 'checkmate' ? (turnOf(playFen(board)) === board.side ? 'lost' : 'won') : 'drew';
}

/** Whether something has happened on the board, or it began from a position of its own. */
export const hasBegun = (board: Board): boolean => board.line.moves.length > 0 || board.line.start !== START_FEN;

/** A game against Stockfish that is going on: a board that was never touched is not one yet. */
export const isGame = (board: Board): boolean => isAgainst(board) && (board.line.moves.length > 0 || playOf(board)!.label !== null) && playEnding(board) === null;

/** Stockfish has to answer: it is the other side's turn and nothing else is going on over the board. */
export function owesMove(board: Board): boolean {
  if (!isAgainst(board) || board.trial || board.show) return false;
  return turnOf(playFen(board)) !== board.side && playEnding(board) === null;
}

function add(board: Board, uci: string, by: 'me' | 'coach' | 'engine'): Board {
  const following = atEnd(board);
  const line = extend({ ...board.line, cursor: board.line.moves.length }, uci, by);
  if (!line) return board;
  return { ...board, line: following ? line : { ...line, cursor: board.line.cursor }, last: null };
}

/** Whether the player has a move to make at the end of the line. Alone they move both sides. */
export const mayPlay = (board: Board): boolean =>
  isPlaying(board) && atEnd(board) && (board.opponent === null || turnOf(playFen(board)) === board.side) && playEnding(board) === null;

export const playMove = (board: Board, uci: string): Board => (mayPlay(board) ? add(board, uci, 'me') : board);

/** Stockfish's answer to `fen`, at the step it played it. Dropped when the game has moved on, or was taken back, in the meantime. */
export function engineMove(board: Board, fen: string, uci: string, step: number): Board {
  if (!owesMove(board) || playFen(board) !== fen) return board;
  const next = add(board, uci, 'engine');
  // From here on it is a game at this step, whatever is measured of the player later.
  return next === board ? board : { ...next, opponent: step };
}

/** Whether there is a move of the player's to take back. */
export const canTakeBack = (board: Board): boolean => isPlaying(board) && board.line.moves.some((move) => move.by !== 'engine');

/** Back to before the player's last move, with Stockfish's answer to it. What the coach played in one go goes in one go. */
export function takeBack(board: Board): Board {
  if (!isPlaying(board)) return board;
  const { moves } = board.line;
  let last = moves.findLastIndex((move) => move.by !== 'engine');
  if (last === -1) return board;
  if (moves[last]!.by === 'coach') while (last > 0 && moves[last - 1]!.by === 'coach') last -= 1;
  const kept = moves.slice(0, last);
  return { ...board, subject: { ...playOf(board)!, resigned: false }, trial: null, show: null, line: { ...board.line, moves: kept, cursor: kept.length } };
}

export const resign = (board: Board): Board => (isGame(board) ? { ...board, subject: { ...playOf(board)!, resigned: true }, trial: null, show: null } : board);

/** The same position again, from the chosen side. */
export const playAgain = (board: Board, side: Color = board.side): Board =>
  isPlaying(board)
    ? { ...board, subject: { ...playOf(board)!, resigned: false }, side, orientation: side, trial: null, show: null, last: null, clue: null, revealed: false, line: { ...board.line, moves: [], cursor: 0 } }
    : board;

// ---------- set up by the coach, or by a button ----------

/** A game against Stockfish that somebody set up. */
export function gameFrom(id: string, start: Partial<Pick<PlayStart, 'title' | 'goal' | 'color' | 'fen'>> & { readonly level?: number | null }): Board {
  const fen = start.fen ?? START_FEN;
  const side = start.color ?? turnOf(fen);
  return freeBoard(id, {
    subject: { kind: 'play', label: start.title ?? AGAINST, goal: start.goal ?? null, resigned: false },
    line: { start: fen, moves: [], cursor: 0 },
    side,
    orientation: side,
    opponent: start.level ?? 'near',
  });
}

/** A position to look at and move about in, with nobody answering. */
export const positionBoard = (id: string, fen: string, set: Partial<Board> = {}): Board =>
  freeBoard(id, { opponent: null, line: { start: fen, moves: [], cursor: 0 }, orientation: turnOf(fen), side: turnOf(fen), ...set });

/**
 * What the coach does on the player's own board, because they asked for it: moves played on it, or a position set up.
 * Null when this board is not one to do that on: a game that was played, a puzzle or a lesson stays as it is.
 */
export function onOwnBoard(board: Board, event: BoardEvent): Board | null {
  if (!isPlaying(board) || event.kind === 'find_move') return null;
  if (event.kind === 'position') {
    return { ...board, subject: PLAY, opponent: null, trial: null, show: null, last: null, clue: null, line: { start: event.fen, moves: [], cursor: 0 }, orientation: event.orientation, side: event.orientation };
  }
  if (!samePlace(playFen(board), event.fen)) return null;
  const at = { ...board, trial: null, show: null, line: { ...board.line, cursor: board.line.moves.length } };
  return event.moves.reduce<Board>((before, move) => add(before, move.uci, 'coach'), at);
}

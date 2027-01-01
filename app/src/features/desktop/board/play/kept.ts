// A game that was played on this board, as the server takes it: for the player's path, and to be looked through. Pure.
import { Chess } from 'chess.js';

import type { GameOutcome, KeepGame, PlayedGame } from '@/api/types';
import { formatDay } from '@/lib/time';

import type { Board, Line } from '../../store/model';
import { gameId, isAgainst, isTwo, leadOf, opponentStep, playEnding, winnerOf } from '../../store/play';

/** A game against Stockfish with its moves so far, or null when there is nothing to keep. Out of time counts as given up. */
export function playedGame(board: Board): PlayedGame | null {
  const { line, opponent, side } = board;
  // Until Stockfish has answered, it is not known at which step it plays.
  if (!isAgainst(board) || typeof opponent !== 'number' || line.moves.length === 0) return null;
  const ending = playEnding(board);
  const lost = (ending === 'resigned' || ending === 'time') && winnerOf(board) !== side;
  return { fen: line.start, color: side, level: opponent, moves: line.moves.map(({ uci }) => uci), resigned: lost };
}

/** What is looked through: the game from after the good move of a puzzle that it goes on from, which was judged already. */
export function lookedThrough(board: Board): Pick<Line, 'start' | 'moves'> {
  const { start, moves } = board.line;
  const lead = leadOf(board);
  return { start: moves[lead - 1]?.fen ?? start, moves: moves.slice(lead) };
}

/** Whether Stockfish can look at the whole game on the server. It takes them only when they are over. */
export const canLookThrough = (board: Board): boolean => lookedThrough(board).moves.length > 0 && playEnding(board) !== null;

/**
 * The game on a board as a board of its own, for when something else takes its place there. The server goes on knowing it by
 * the same name, and two windows that do this at once make the same board. Null when it is no game yet: one move without an
 * answer is a try.
 */
export function setApart(board: Board): Board | null {
  if (board.subject.kind !== 'play' || !(isAgainst(board) || isTwo(board)) || !(canLookThrough(board) || lookedThrough(board).moves.length > 1)) return null;
  const game = gameId(board);
  const { line } = board;
  // A game that was set aside before can give way where it hangs now.
  const id = board.id === `${game}-kept` ? `${board.id}-kept` : `${game}-kept`;
  return { ...board, id, subject: { ...board.subject, game, after: null, warning: null }, line: { ...line, cursor: line.moves.length }, trial: null, show: null, clue: null, drawn: null };
}

const RESULTS = { white: '1-0', black: '0-1', nobody: '1/2-1/2' } as const;
const ENDS = { time: 'on time', resigned: 'by resignation' } as const;

/** What the game is called where it is looked at: against whom, and how it came out for the player, or for White of two people. */
export function lookedAt(board: Board): { readonly opponent: string; readonly outcome: GameOutcome } {
  const winner = winnerOf(board);
  const outcome = winner === null || winner === 'nobody' ? 'drew' : winner === board.side ? 'won' : 'lost';
  return { opponent: isAgainst(board) ? `Stockfish${opponentStep(board)}` : 'Black', outcome };
}

/** The game to be looked at, from the player's side, or White's when two people played. It counts as none of the player's own. */
export function keepGame(board: Board, at: Date): KeepGame {
  const { start, moves } = lookedThrough(board);
  const chess = new Chess(start);
  for (const { uci } of moves) chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  const { opponent } = lookedAt(board);
  const mine = isAgainst(board) ? 'You' : 'White';
  const result = RESULTS[winnerOf(board) ?? 'nobody'];
  const ending = playEnding(board);
  const headers = {
    White: board.side === 'white' ? mine : opponent,
    Black: board.side === 'white' ? opponent : mine,
    Date: formatDay(at.toISOString()).replaceAll('-', '.'),
    Result: result,
    ...(ending === 'time' || ending === 'resigned' ? { Termination: `Won ${ENDS[ending]}` } : {}),
  };
  for (const [name, value] of Object.entries(headers)) chess.setHeader(name, value);
  return { pgn: chess.pgn(), side: board.side, yours: false, result };
}

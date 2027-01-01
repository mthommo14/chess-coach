// What of the board on show can be taken along as text: the game as a PGN, the position as a FEN, and the words under a
// picture of it. Pure.
import { Chess } from 'chess.js';

import type { AiGame, Color } from '@/api/types';
import { formatDay } from '@/lib/time';

import { lineOn } from '../board/onShow';
import { partOfDay, upperFirst } from '../format';
import { endingOf, nameAt, shownFen } from '../store/line';
import { colorName, other, turnOf, type Board } from '../store/model';
import { isAgainst, opponentStep, winnerOf } from '../store/play';

/** Whether the board has a game of its own, and not the moves of a puzzle or a lesson. */
export const hasGame = ({ subject, line }: Board): boolean => (subject.kind === 'play' || subject.kind === 'game' || subject.kind === 'ai') && line.moves.length > 0;

const RESULTS = { white: '1-0', black: '0-1', nobody: '1/2-1/2' } as const;

interface Header {
  readonly White?: string;
  readonly Black?: string;
  readonly Date?: string;
  readonly Result?: string;
}

const sides = (side: Color, mine: string, theirs: string): Header => (side === 'white' ? { White: mine, Black: theirs } : { White: theirs, Black: mine });

/** "Morphy against Duke Karl" are White and Black. */
function between(title: string | null): Header {
  const names = title?.split(' against ') ?? [];
  return names.length === 2 ? { White: names[0], Black: names[1] } : {};
}

/** "2026.12.20", with question marks for what is not known. */
const dateOf = (at: string): string => (partOfDay(at) ? `${at}-??-??`.slice(0, 10) : formatDay(at)).replaceAll('-', '.');

/** Who played, when and how it ended, as far as the board knows. What is left out is a question mark in the PGN. */
function headerOf(board: Board, me: string): Header {
  const { subject, side } = board;
  switch (subject.kind) {
    case 'play': {
      const winner = winnerOf(board);
      return { ...(isAgainst(board) ? sides(side, me, `Stockfish${opponentStep(board)}`) : {}), ...(winner ? { Result: RESULTS[winner] } : {}) };
    }
    case 'game': {
      const { ready, players, opponent, outcome, endedAt } = subject;
      if (!ready) return {};
      const winner = outcome === 'drew' ? 'nobody' : outcome === 'won' ? side : other(side);
      return {
        ...(players ? between(players) : opponent ? sides(side, me, opponent) : {}),
        ...(endedAt ? { Date: dateOf(endedAt) } : {}),
        Result: RESULTS[winner],
      };
    }
    default:
      return between('title' in subject ? subject.title : null);
  }
}

const movesOf = (pgn: string): string => {
  const chess = new Chess();
  chess.loadPgn(pgn);
  return chess.history({ verbose: true }).map(({ lan }) => lan).join(' ');
};

/** The whole game on the board, whatever move of it is on show. `me` is what the player is called, and `ai` the game between AIs that the server has. */
export function pgnOf(board: Board, { me, ai }: { readonly me: string; readonly ai: AiGame | null }): string {
  const { subject, line } = board;
  const moves = line.moves.map(({ uci }) => uci);
  if (subject.kind === 'ai' && ai?.id === subject.id && ai.pgn) return ai.pgn;
  // One that was pasted goes on as it came, with all that its header says, until somebody plays on in it.
  if (subject.kind === 'play' && subject.pasted && movesOf(subject.pasted) === moves.join(' ')) return subject.pasted;
  const chess = new Chess(line.start);
  for (const uci of moves) chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  for (const [name, value] of Object.entries(headerOf(board, me))) if (value) chess.setHeader(name, value);
  return chess.pgn();
}

const ENDS = { checkmate: 'checkmate', stalemate: 'stalemate', draw: 'a draw' } as const;

/** "2...d5, White to move": what somebody who only sees the picture has to know. */
export function underPicture(board: Board): string {
  const line = lineOn(board);
  const ending = endingOf(line);
  const now = ending ? ENDS[ending] : `${colorName(turnOf(shownFen(board)))} to move`;
  const move = nameAt(line, line.cursor);
  return move ? `${move}, ${now}` : upperFirst(now);
}

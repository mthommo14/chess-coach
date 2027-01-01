// A game in words, for who does not see the board: how it begins, and after each move whose it was, and whose turn it
// is now. Pure.
import { Chess, type Square } from 'chess.js';

import { checkSquare } from '@/features/board/pieces';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { sayMove } from '../../format';
import { colorName, other, turnOf, type Board } from '../../store/model';
import { isAgainst, isGame, isTakenBack, isTwo, leadOf, opponentStep, owesMove, playFen, warningOf } from '../../store/play';
import { howItEnded } from '../../store/status';
import { pieceName } from '../pieces';
import { riskWords } from './risk';

const sentences = (parts: readonly (string | null)[]) => parts.flatMap((part) => (part ? [`${part}.`] : [])).join(' ');

/** "Hint: the pawn on e2", or "Hint: the pawn on e2 to e4". Null where nothing stands. */
export function hintWords(fen: string, square: string, to?: string): string | null {
  const piece = new Chess(fen).get(square as Square);
  if (!piece) return null;
  const [, name] = pieceName(`${piece.color}${piece.type.toUpperCase()}` as PieceCode).split(' ');
  return `Hint: the ${name} on ${square}${to ? ` to ${to}` : ''}`;
}

/** The piece first, and its move as well when it was asked for again. */
export function hintOf({ clue }: Board, fen: string): string | null {
  const square = clue?.fen === fen ? clue.squares[0] : undefined;
  return clue && square ? hintWords(fen, square, clue.arrows[0]?.to ?? clue.squares[1]) : null;
}

/** "A game against Stockfish, step 3. You are White. Your move." Empty once a move was made. */
export function beginningOf(board: Board): string {
  if (board.line.moves.length > leadOf(board) || !isGame(board)) return '';
  const hint = hintOf(board, playFen(board));
  if (hint) return sentences([hint]);
  const turn = turnOf(playFen(board));
  if (isTakenBack(board)) return sentences(['Taken back to the beginning', isTwo(board) ? `${colorName(turn)} to move` : 'Your move']);
  if (isTwo(board)) return sentences(['A game for two people', `${colorName(turn)} to move`]);
  return sentences([`A game against Stockfish${opponentStep(board)}`, `You are ${colorName(board.side)}`, turn === board.side ? 'Your move' : 'Stockfish begins']);
}

/**
 * "Stockfish: knight f6. You are in check. Your move." Null when the newest move of a game is not what is on the board, and
 * empty while there is only the move that it began with.
 */
export function saidInGame(board: Board): string | null {
  const { moves, cursor } = board.line;
  const last = moves.at(-1);
  if (!last || cursor < moves.length || board.trial || board.show || !(isAgainst(board) || isTwo(board))) return null;
  if (moves.length === leadOf(board)) return '';
  const turn = turnOf(playFen(board));
  const who = isTwo(board) ? colorName(other(turn)) : last.by === 'engine' ? 'Stockfish' : 'You';
  // That it is check or mate is said in the next sentence.
  const played = sayMove(last.san.replace(/[+#]$/, ''));
  const move = isTakenBack(board) ? `Taken back. The move before: ${played}` : `${who}: ${played}`;
  const ended = howItEnded(board);
  if (ended) return sentences([move, ended]);
  const risk = warningOf(board);
  if (risk) return `${sentences([move])} ${riskWords(risk)} Take it back?`;
  if (owesMove(board)) return sentences([move, checkSquare(playFen(board)) !== null ? 'Check' : null]);
  const hint = hintOf(board, playFen(board));
  if (hint) return sentences([hint]);
  const checked = checkSquare(playFen(board)) !== null;
  return isTwo(board) ? sentences([move, checked ? `${colorName(turn)} is in check` : null, `${colorName(turn)} to move`]) : sentences([move, checked ? 'You are in check' : null, 'Your move']);
}

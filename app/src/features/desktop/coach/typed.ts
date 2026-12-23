// What is typed can be something to do and not something to ask: a move, or the words of an answer that can be pressed. Pure.
import { Chess } from 'chess.js';

import { shownFen } from '../store/line';
import type { Board } from '../store/model';
import { isMyMove } from '../store/names';
import { mayPlay } from '../store/play';
import type { Offer } from './offers';

/** A move without its number and without what others say about it: "12. Nxf7+!" is "Nxf7". */
const bare = (text: string) =>
  text
    .trim()
    .replace(/^\d+\s*\.+\s*/, '')
    .replace(/[+#!]+$/, '')
    .replace(/^0-0-0$|^o-o-o$/i, 'O-O-O')
    .replace(/^0-0$|^o-o$/i, 'O-O')
    .replace(/[-=x]/g, (sign) => (sign === '-' ? '-' : ''));

/** The legal move that these words are, as UCI, and null when they are anything else. A question about a move is no move. */
export function moveTyped(fen: string, text: string): string | null {
  const words = bare(text);
  if (words === '' || /\s/.test(words)) return null;
  const moves = new Chess(fen).moves({ verbose: true }).map((move) => ({ uci: move.lan, san: bare(move.san) }));
  const squares = words.replace('-', '').toLowerCase();
  // "bc4" can be a pawn or a bishop, so the capital counts first, and without it only what can be one move alone.
  const exact = moves.find(({ uci, san }) => san === words || uci === squares);
  if (exact) return exact.uci;
  const loose = moves.filter(({ san }) => san.toLowerCase() === words.toLowerCase());
  return loose.length === 1 ? loose[0]!.uci : null;
}

/** The move typed on a board that waits for one of the player's. */
export function playTyped(board: Board, text: string): string | null {
  const free = !board.trial && !board.show && mayPlay(board);
  return free || isMyMove(board) ? moveTyped(shownFen(board), text) : null;
}

const plain = (text: string) => text.trim().toLowerCase().replace(/[.!?]+$/, '');

/** The answer whose words were typed. One that only asks the coach is asked like anything else. */
export const offerTyped = (options: readonly Offer[], text: string): Offer | null =>
  options.find(({ label, message, act }) => act && (plain(label) === plain(text) || plain(message) === plain(text))) ?? null;

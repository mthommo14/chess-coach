// What is typed can be something to do and not something to ask: a move, or the words of an answer that can be pressed. Pure.
import { Chess, type PieceSymbol, type Square } from 'chess.js';

import { reaches, whyNot } from '../board/play/refused';
import { shownFen } from '../store/line';
import type { Board, Workspace } from '../store/model';
import { isMyMove } from '../store/names';
import { isAgainst, isGame, mayPlay } from '../store/play';
import { isBeforeQuestion } from '../store/soFar';
import { isUnsolved, sessionOf } from '../store/subjects';
import type { Offer } from './offers';

const LETTER: Readonly<Record<string, string>> = { king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: '' };
const SPOKEN = /^(?:my |the )?(king|queen|rook|bishop|knight|pawn)(?: (?:on |from )?([a-h][1-8]))?(?: to| takes(?: on)?)? ([a-h][1-8])$/;

/** A move said in words, as it is written: "I play knight to f3" is "Nf3". Anything else stays what it is. */
function written(text: string): string {
  const words = text.trim().replace(/^(?:i )?(?:play|move)\s+/i, '');
  const plain = words.toLowerCase().replace(/[.!]+$/, '').replace(/\s+/g, ' ');
  const castle = /^castles? (king|queen)[ -]?side$/.exec(plain);
  if (castle) return castle[1] === 'king' ? 'O-O' : 'O-O-O';
  const [, piece, from, to] = SPOKEN.exec(plain) ?? [];
  return piece ? (from ?? LETTER[piece]!) + to! : words;
}

/** A move without its number and without what others say about it: "12. Nxf7+!" is "Nxf7". */
const bare = (text: string) =>
  text
    .trim()
    .replace(/^\d+\s*\.+\s*/, '')
    .replace(/[+#!]+$/, '')
    .replace(/^0-0-0$|^o-o-o$/i, 'O-O-O')
    .replace(/^0-0$|^o-o$/i, 'O-O')
    .replace(/[-=x]/g, (sign) => (sign === '-' ? '-' : ''));

const SHAPE = /^([KQRBN]?)([a-h]?)([1-8]?)([a-h][1-8])[QRBN]?$/;

/** The legal move that these words are, as UCI, and null when they are anything else. A question about a move is no move. */
export function moveTyped(fen: string, text: string): string | null {
  const words = bare(written(text));
  if (words === '' || /\s/.test(words)) return null;
  const moves = new Chess(fen).moves({ verbose: true }).map((move) => ({ uci: move.lan, san: bare(move.san), piece: move.piece }));
  const squares = words.replace('-', '').toLowerCase();
  // "bc4" can be a pawn or a bishop, so the capital counts first, and without it only what can be one move alone.
  const exact = moves.find(({ uci, san }) => san === words || uci === squares);
  if (exact) return exact.uci;
  const loose = moves.filter(({ san }) => san.toLowerCase() === words.toLowerCase());
  if (loose.length === 1) return loose[0]!.uci;
  // "Ngf3" says where the knight comes from, also when only one can go there.
  const plain = words.replace('-', '');
  const [, letter, file = '', row = '', to] = SHAPE.exec(plain) ?? SHAPE.exec(plain.charAt(0).toUpperCase() + plain.slice(1)) ?? [];
  const fuller = moves.filter(({ uci, piece }) => piece === (letter || 'p').toLowerCase() && uci.slice(2) === to && uci.startsWith(file) && uci.slice(1).startsWith(row));
  return fuller.length === 1 ? fuller[0]!.uci : null;
}

/** The move typed on a board that waits for one of the player's. */
export function playTyped(board: Board, text: string): string | null {
  const free = !board.trial && !board.show && mayPlay(board);
  return free || isMyMove(board) ? moveTyped(shownFen(board), text) : null;
}

/** What a typed move is called, and the position it leads to, for the text box to say before it is sent. */
export function typedMove(board: Board, text: string): { readonly san: string; readonly fen: string } | null {
  const uci = playTyped(board, text);
  if (!uci) return null;
  const { san, after } = new Chess(shownFen(board)).move(uci);
  return { san, fen: after };
}

/** A slip of the finger: written like a move, to a square that no board has. */
const NOWHERE = /^[KQRBN]?[a-h]?[1-8]?([a-z]\d)$/i;

/** What to do first, where a move is wanted and cannot be played this moment. Null where none is wanted: what was typed goes to the coach. */
function notNow(board: Board): string | null {
  if (isAgainst(board) && isGame(board)) return 'It is Stockfish’s move. Type yours once it has moved.';
  if (board.trial || !isUnsolved(board)) return null;
  if (isBeforeQuestion(board)) return 'This is an earlier move. Go back to the puzzle to play.';
  return sessionOf(board)?.puzzle?.phase === 'choosing' ? 'Choose first how to go on.' : 'It is not your move yet. Type it in a moment.';
}

/** Why the move typed in a game or a puzzle cannot be played now, and null when the words are no move or the board waits for none. */
export function whyNotTyped(board: Board, text: string): string | null {
  const words = bare(written(text)).replace(/^([a-h][1-8])-/i, '$1');
  const castles = words.startsWith('O-O');
  const shape = [words, words.charAt(0).toUpperCase() + words.slice(1), words.toLowerCase()].map((one) => SHAPE.exec(one)).find((one) => one);
  const nowhere = shape ? null : NOWHERE.exec(words);
  if (!castles && !shape && !nowhere) return null;
  if (!isMyMove(board)) return notNow(board);
  if (nowhere) return `There is no square ${nowhere[1]!.toLowerCase()}.`;
  const fen = shownFen(board);
  const chess = new Chess(fen);
  if (!shape) return chess.inCheck() ? 'You are in check, and that does not help.' : 'You cannot castle here.';
  const [, letter = '', file = '', row = '', to = ''] = shape;
  const square = to as Square;
  const type = (letter || 'p').toLowerCase() as PieceSymbol;
  // Two squares are the piece on the first of them, and "e5" is the pawn that stands on its file.
  const from =
    file && row
      ? [(file + row) as Square].filter((one) => chess.get(one)?.color === chess.turn())
      : chess.findPiece({ type, color: chess.turn() }).filter((one) => one.startsWith(file || (letter ? '' : to[0]!)) && one.endsWith(row));
  const can = chess.moves({ verbose: true }).filter((move) => move.to === square && from.includes(move.from));
  if (can.length > 1 && can[0]!.from !== can.at(-1)!.from) return `Two of yours can go to ${to}. Say which one, like ${can[0]!.san}.`;
  const queen = can.find(({ promotion }) => promotion === 'q');
  if (queen) return `Say which piece the pawn becomes, like ${queen.san}.`;
  const one = from.find((from) => reaches(chess, from, square)) ?? from[0];
  return one ? whyNot(fen, one, to) : 'That is not a move here.';
}

const POINTS = /\bhere\b|\bthis\b(?! (?:week|month|year|time|way|app)\b)|\bthe board\b/i;

/**
 * Whether words typed on a page of the library are about what the page shows on the board. The text box there asks what
 * somebody wants, and what is on show is often only the first thing of the page.
 */
export const isAboutShown = (space: Pick<Workspace, 'library' | 'at'>, text: string): boolean => (space.library === 'encyclopedia' && space.at !== null) || POINTS.test(text);

const plain = (text: string) => text.trim().toLowerCase().replace(/[.!?]+$/, '');

/** The answer whose words were typed. One that only asks the coach is asked like anything else. */
export const offerTyped = (options: readonly Offer[], text: string): Offer | null =>
  options.find(({ label, message, act, open }) => (act || open) && (plain(label) === plain(text) || plain(message) === plain(text))) ?? null;

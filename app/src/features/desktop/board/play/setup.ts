// A position that is put together by hand: the pieces on the board, who is to move, which castling is still possible, and
// the pawn that can be taken en passant. Pure. What it says is wrong is what the rules of the game do not allow.
import { Chess } from 'chess.js';

import type { Color } from '@/api/types';
import { squareToCell } from '@/features/board/geometry';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { colorName, other, START_FEN } from '../../store/model';

/** Castling as a FEN writes it: White's kingside and queenside, then Black's. */
export type Right = 'K' | 'Q' | 'k' | 'q';

export interface Setup {
  readonly pieces: Readonly<Record<string, PieceCode>>;
  readonly turn: Color;
  /** Castling that the player has ruled out. */
  readonly lost: readonly Right[];
  /** The square behind a pawn that has just gone two squares, as a FEN names it. */
  readonly passed: string | null;
}

const FILES = 'abcdefgh';
const MOST_PIECES = 16;
const MOST_PAWNS = 8;
/** How many of each a side begins with. Any more of them were pawns. */
const AT_HOME = { Q: 1, R: 2, B: 2, N: 2 } as const;

/** Where the king and the rook of each castling have to stand. */
const HOMES: Readonly<Record<Right, readonly [string, PieceCode, string, PieceCode]>> = {
  K: ['e1', 'wK', 'h1', 'wR'],
  Q: ['e1', 'wK', 'a1', 'wR'],
  k: ['e8', 'bK', 'h8', 'bR'],
  q: ['e8', 'bK', 'a8', 'bR'],
};
export const RIGHTS: readonly { readonly right: Right; readonly label: string }[] = [
  { right: 'K', label: 'White, kingside' },
  { right: 'Q', label: 'White, queenside' },
  { right: 'k', label: 'Black, kingside' },
  { right: 'q', label: 'Black, queenside' },
];

export const EMPTY: Setup = { pieces: {}, turn: 'white', lost: [], passed: null };

/** Read by hand, because the rules of chess.js refuse a board that is still without its kings. */
export function setupFrom(fen: string): Setup {
  const [placement = '', turn, rights = '-', passed = '-'] = fen.split(' ');
  const pieces = Object.fromEntries(
    placement.split('/').flatMap((row, down) => {
      const squares = [...row].flatMap((one) => (Number(one) ? Array<string>(Number(one)).fill('') : [one]));
      return squares.flatMap((one, file) => (one ? [[`${FILES[file]}${8 - down}`, `${one === one.toUpperCase() ? 'w' : 'b'}${one.toUpperCase()}` as PieceCode]] : []));
    }),
  );
  const setup: Setup = { pieces, turn: turn === 'b' ? 'black' : 'white', lost: [], passed: /^[a-h][36]$/.test(passed) ? passed : null };
  return { ...setup, lost: possible(setup).filter((right) => !rights.includes(right)) };
}

/** A position that was typed or pasted as a FEN, also one that cannot be so yet. Null when it is none. */
export function readSetup(text: string): Setup | null {
  const [placement = '', turn = 'w'] = text.trim().split(/\s+/);
  const rows = placement.split('/');
  const isRow = (row: string) => /^[1-8kqrbnp]+$/i.test(row) && [...row].reduce((sum, one) => sum + (Number(one) || 1), 0) === 8;
  return rows.length === 8 && rows.every(isRow) && /^[wb]$/.test(turn) ? setupFrom(text.trim().split(/\s+/).join(' ')) : null;
}

/** Puts a piece on a square, or takes away what is there. Each side has one king, so a second one is the first one moved. */
export function put(setup: Setup, square: string, code: PieceCode | null): Setup {
  const pieces = Object.fromEntries(Object.entries(setup.pieces).filter(([at, one]) => at !== square && !(code?.[1] === 'K' && one === code)));
  return { ...setup, pieces: code ? { ...pieces, [square]: code } : pieces };
}

/** Takes a piece to another square, or off the board. */
export function shift(setup: Setup, from: string, to: string | null): Setup {
  const code = setup.pieces[from];
  if (!code || from === to) return setup;
  const lifted = put(setup, from, null);
  return to ? put(lifted, to, code) : lifted;
}

/** The castling that is possible with the pieces where they stand. */
export const possible = ({ pieces }: Setup): readonly Right[] =>
  RIGHTS.map(({ right }) => right).filter((right) => {
    const [king, isKing, rook, isRook] = HOMES[right];
    return pieces[king] === isKing && pieces[rook] === isRook;
  });

export const allows = (setup: Setup, right: Right): boolean => possible(setup).includes(right) && !setup.lost.includes(right);

export const toggle = (setup: Setup, right: Right): Setup => ({
  ...setup,
  lost: setup.lost.includes(right) ? setup.lost.filter((one) => one !== right) : [...setup.lost, right],
});

/** The square behind the pawn that has just gone two squares, while the pieces stand as they do after such a move. */
function behind({ pieces, turn, passed }: Setup): string | null {
  if (!passed) return null;
  const [file, rank] = passed;
  const [left, at, now, pawn] = turn === 'white' ? ['7', '6', '5', 'bP'] : ['2', '3', '4', 'wP'];
  return rank === at && pieces[`${file}${now}`] === pawn && !pieces[passed] && !pieces[`${file}${left}`] ? passed : null;
}

export function fenOf(setup: Setup): string {
  const rows = [8, 7, 6, 5, 4, 3, 2, 1].map((rank) =>
    [...FILES]
      .map((file) => {
        const code = setup.pieces[`${file}${rank}`];
        return code ? (code[0] === 'w' ? code[1]! : code[1]!.toLowerCase()) : '1';
      })
      .join('')
      .replace(/1+/g, (empty) => String(empty.length)),
  );
  const rights = RIGHTS.flatMap(({ right }) => (allows(setup, right) ? [right] : [])).join('') || '-';
  const written = (square: string) => `${rows.join('/')} ${setup.turn === 'white' ? 'w' : 'b'} ${rights} ${square} 0 1`;
  const square = behind(setup);
  // As in every other FEN of the app, chess.js names it only when a pawn can take there.
  return written(square ? new Chess(written(square), { skipValidation: true }).fen().split(' ')[3]! : '-');
}

/** The pieces at home. */
export const FULL: Setup = setupFrom(START_FEN);

/** What cannot be so in a game, in one sentence, or null when it is a position. */
export function problemOf(setup: Setup): string | null {
  const all = Object.entries(setup.pieces);
  if (!all.some(([, code]) => code[1] === 'K')) return 'Each side needs a king.';
  for (const side of ['white', 'black'] as const) {
    const mine = all.filter(([, code]) => code[0] === side[0]);
    const count = (kind: string) => mine.filter(([, code]) => code[1] === kind).length;
    if (count('K') === 0) return `${colorName(side)} needs a king.`;
    if (count('K') > 1) return `${colorName(side)} has more than one king.`;
    if (count('P') > MOST_PAWNS) return `${colorName(side)} has more than eight pawns.`;
    if (mine.length > MOST_PIECES) return `${colorName(side)} has more than sixteen pieces.`;
    const extra = Object.entries(AT_HOME).reduce((sum, [kind, most]) => sum + Math.max(0, count(kind) - most), 0);
    if (count('P') + extra > MOST_PAWNS) return `${colorName(side)} has too many pieces. Each extra one costs a pawn.`;
  }
  if (all.some(([square, code]) => code[1] === 'P' && (square[1] === '1' || square[1] === '8'))) return 'A pawn cannot stand on the first or the last row.';
  const [one, two] = all.flatMap(([square, code]) => (code[1] === 'K' ? [squareToCell(square, 'white')] : []));
  if (Math.abs(one!.col - two!.col) <= 1 && Math.abs(one!.row - two!.row) <= 1) return 'The two kings cannot stand beside each other.';
  const waits = other(setup.turn);
  const checked = (side: Color) => new Chess(fenOf({ ...setup, turn: side })).inCheck();
  if (!checked(waits)) return null;
  return checked(setup.turn) ? 'Both kings are in check, and only one can be.' : `${colorName(waits)} is in check, so ${colorName(waits)} has to be the one to move.`;
}

/** What cannot be so in a position that was typed or pasted, and null for one that can be and for any other text. */
export function problemIn(text: string): string | null {
  const setup = readSetup(text);
  return setup && problemOf(setup);
}

/**
 * The position that a text is, as a board takes it: only with the castling that its pieces allow. Null when it is none, or
 * cannot be so in a game: neither chess.js nor Stockfish goes on from there.
 */
export function positionIn(text: string): string | null {
  const setup = readSetup(text);
  if (!setup || problemOf(setup) !== null) return null;
  try {
    const counts = new Chess(text.trim()).fen().split(' ').slice(4);
    return [...fenOf(setup).split(' ').slice(0, 4), ...counts].join(' ');
  } catch {
    return null;
  }
}

/** How a position that can be so has ended already, or null when there is something to play. */
export function endOf(setup: Setup): string | null {
  const chess = new Chess(fenOf(setup));
  if (chess.isCheckmate()) return 'This is checkmate.';
  if (chess.isStalemate()) return 'This is stalemate.';
  return chess.isInsufficientMaterial() ? 'Neither side can win this.' : null;
}

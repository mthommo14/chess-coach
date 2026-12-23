// The moves in the coach's words, and the position each one is about, so that pressing "15...Qf6" shows it on the board.
// A move is found only where chess.js says it is legal: in a line the conversation already has, or after a move that
// was found just before it. Everything else stays words, because a button that shows the wrong position is worse than
// none. Pure.
import { Chess } from 'chess.js';

import { sayMove } from '../format';
import { START_FEN } from '../store/model';

export interface FoundMove {
  readonly uci: string;
  readonly san: string;
}

/** Moves from a position: something the words can be about. */
export interface KnownLine {
  readonly start: string;
  readonly moves: readonly FoundMove[];
}

export type Piece =
  | { readonly kind: 'words'; readonly text: string }
  /** A move as it was written, with its number, and the line that ends in it. */
  | { readonly kind: 'move'; readonly number: string; readonly san: string; readonly line: KnownLine };

/** "7.", "7...", "7. ", "..." before a move; then the move; then a check sign. "!?" after it stays with the words. */
const MOVE =
  /(?<![\w/-])(?:(\d{1,3})\s?(\.{3}|\u2026|\.(?!\.))\s?|(\.{3}|\u2026))?((?:O-O-O|O-O|0-0-0|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)[+#]?)(?![\w/-])/g;
const PAWN_STEP = /^[a-h][1-8](?:=[QRBN])?[+#]?$/;
/** What can stand between two moves of one line: "1.e4 e5", "8.Nxe5 Bxd1, and 9.Bxf7+". */
const JOINS = /^[\s,;]*(?:(?:and|then|and then)\s+)?$/;
const PLAYS = /\bplay(?:s|ed|ing)?\s+$/i;

/** One position of a line, with the moves that lead there. */
interface Place {
  readonly line: KnownLine;
  readonly length: number;
}

interface Wanted {
  readonly number: number | null;
  readonly black: boolean | null;
}

const START: KnownLine = { start: START_FEN, moves: [] };

function boardAt({ line, length }: Place): Chess | null {
  const chess = new Chess(line.start);
  try {
    for (const { uci } of line.moves.slice(0, length)) chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  } catch {
    return null;
  }
  return chess;
}

/** The move number and the side to move a number of moves into a line, without playing them. */
function countAt({ line, length }: Place): { readonly number: number; readonly black: boolean } {
  const fields = line.start.split(' ');
  const half = (Number(fields[5]) || 1) * 2 + (fields[1] === 'b' ? 1 : 0) + length;
  return { number: Math.floor(half / 2), black: half % 2 === 1 };
}

function fits(place: Place, { number, black }: Wanted): boolean {
  const here = countAt(place);
  return (number === null || here.number === number) && (black === null || here.black === black);
}

function play(place: Place, san: string): KnownLine | null {
  const chess = boardAt(place);
  if (!chess) return null;
  try {
    const { from, to, promotion = '', san: name } = chess.move(san.replaceAll('0', 'O'));
    return { start: place.line.start, moves: [...place.line.moves.slice(0, place.length), { uci: `${from}${to}${promotion}`, san: name }] };
  } catch {
    return null;
  }
}

const places = (line: KnownLine): Place[] => Array.from({ length: line.moves.length + 1 }, (_, length) => ({ line, length }));
const last = (line: KnownLine): Place => ({ line, length: line.moves.length });

/**
 * Reads words in the order they stand, and remembers the moves it has found, so that "8.Nxe5 Bxd1 9.Bxf7+" goes on from
 * move to move. `lines` are what the words can be about, the likeliest first. `at` is the position on the board then.
 */
export function moveReader(lines: readonly KnownLine[], at: Place | null = null) {
  /** The lines the words themselves have made, the newest first. */
  const made: KnownLine[] = [];
  /** Whether the words before this end in a move, so that the next one can follow it. */
  let follows = false;

  function find(san: string, wanted: Wanted): KnownLine | null {
    if (follows) {
      const next = last(made[0]!);
      const found = fits(next, wanted) ? play(next, san) : null;
      if (found) return found;
    }
    if (wanted.number === null && wanted.black === null) {
      // Without a number it is about the position on the board, or it is a move of one of the lines.
      const here = at ? play(at, san) : null;
      if (here) return here;
      const plain = san.replace(/[+#]$/, '').replaceAll('0', 'O');
      for (const line of [...made, ...lines]) {
        const index = line.moves.findIndex((move) => move.san.replace(/[+#]$/, '') === plain);
        if (index !== -1) return { start: line.start, moves: line.moves.slice(0, index + 1) };
      }
      return null;
    }
    const near = at && fits(at, wanted) ? [at] : [];
    for (const place of [...made.flatMap((line) => places(line).reverse()), ...near, ...[...lines, START].flatMap(places)]) {
      if (!fits(place, wanted)) continue;
      const found = play(place, san);
      if (found) return found;
    }
    return null;
  }

  return function read(text: string): Piece[] {
    const pieces: Piece[] = [];
    let from = 0;
    const words = (to: number) => {
      if (to > from) pieces.push({ kind: 'words', text: text.slice(from, to) });
    };
    for (const match of text.matchAll(MOVE)) {
      const [whole, number, dots, bare, san] = match as unknown as [string, string | undefined, string | undefined, string | undefined, string];
      const between = text.slice(from, match.index);
      follows &&= JOINS.test(between);
      const numbered = number !== undefined || bare !== undefined;
      // "e4" alone is a square, unless it goes on from a move or somebody plays it.
      if (!numbered && !follows && PAWN_STEP.test(san) && !PLAYS.test(between)) {
        follows = false;
        continue;
      }
      const line = find(san, { number: number === undefined ? null : Number(number), black: numbered ? (bare ?? dots) !== '.' : null });
      follows = line !== null;
      if (!line) continue;
      words(match.index);
      made.unshift(line);
      pieces.push({ kind: 'move', number: whole.slice(0, whole.length - san.length).replace(/\s/g, ''), san, line });
      from = match.index + whole.length;
    }
    follows &&= JOINS.test(text.slice(from));
    words(text.length);
    return pieces;
  };
}

export type MoveReader = ReturnType<typeof moveReader>;

/**
 * The line that a question is about when it says all of it: "What is the idea behind 1.e4 e5 2.Nf3?" Null when the words
 * play no moves from the beginning of a game, or two lines that part.
 */
export function lineIn(text: string): KnownLine | null {
  const lines = moveReader([])(text).flatMap((piece) => (piece.kind === 'move' ? [piece.line] : []));
  const longest = lines.reduce<KnownLine | null>((best, line) => (best && best.moves.length >= line.moves.length ? best : line), null);
  if (!longest || longest.moves.length < 2) return null;
  return lines.every(({ moves }) => moves.every(({ uci }, index) => uci === longest.moves[index]!.uci)) ? longest : null;
}

/** The same words with every move said, for a screen reader: "knight takes f7". A square stays a square. */
export const sayMoves = (text: string): string =>
  text.replace(MOVE, (whole, number: string | undefined, _dots, _bare, san: string) => {
    if (number === undefined && PAWN_STEP.test(san)) return whole;
    return `${number === undefined ? '' : `${number}, `}${sayMove(san.replaceAll('0', 'O'))}`;
  });

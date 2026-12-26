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

/** A move with the signs that touch it, or the words that are left without those. */
export type Tied = Extract<Piece, { readonly kind: 'words' }> | (Extract<Piece, { readonly kind: 'move' }> & { readonly before: string; readonly after: string });

/** A comma, or the end of a sentence. "..." is none, because it belongs to the next move. */
const CLOSES = /^(?:[,;:!?)\]]|\.(?!\.))+/;
/** The same with quotes, which can also begin a new paragraph. */
const CLOSES_HERE = /^(?:[,;:!?)\]"\u201d]|['\u2019]s?|\.(?!\.))+/;
const OPENS = /(?<=^|\s)["'([\u2018\u201c]+$/;

/**
 * The pieces with each move holding on to the signs that touch it. It is a button, and a browser begins a new line right
 * after one, so that a comma could stand first in it. The sign is often in the next text, where the move is bold.
 */
export function tied(texts: readonly (readonly Piece[])[]): readonly (readonly Tied[])[] {
  const all = texts.flatMap((pieces) => pieces.map((piece, index) => ({ piece, first: index === 0 })));
  const parts = all.map(({ piece, first }, index) => {
    if (piece.kind === 'move') return null;
    const close = all[index - 1]?.piece.kind === 'move' ? ((first ? CLOSES : CLOSES_HERE).exec(piece.text)?.[0] ?? '') : '';
    const rest = piece.text.slice(close.length);
    const open = all[index + 1]?.piece.kind === 'move' ? (OPENS.exec(rest)?.[0] ?? '') : '';
    return { close, text: rest.slice(0, rest.length - open.length), open };
  });
  let at = 0;
  return texts.map((pieces) =>
    pieces.map((piece) => {
      const index = at++;
      return piece.kind === 'move' ? { ...piece, before: parts[index - 1]?.open ?? '', after: parts[index + 1]?.close ?? '' } : { ...piece, text: parts[index]!.text };
    }),
  );
}

/** "7.", "7...", "7. ", "..." before a move; then the move; then a check sign. "!?" after it stays with the words. */
const MOVE =
  /(?<![\w/-])(?:(\d{1,3})\s?(\.{3}|\u2026|\.(?!\.))\s?|(\.{3}|\u2026))?((?:O-O-O|O-O|0-0-0|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][1-8](?:=[QRBN])?)[+#]?)(?![\w/-])/g;
const PAWN_STEP = /^[a-h][1-8](?:=[QRBN])?[+#]?$/;
/** What can stand between two moves of one line: "1.e4 e5", "8.Nxe5 Bxd1, and 9.Bxf7+". */
const JOINS = /^[\s,;]*(?:(?:and|then|and then)\s+)?$/;
const PLAYS = /\bplay(?:s|ed|ing)?\s+$/i;

/** One position of a line, with the moves that lead there. */
export interface Place {
  readonly line: KnownLine;
  readonly length: number;
}

/** A move as the words name it, wherever it may be found. */
interface Mention {
  /** In which of the texts it stands, and where. */
  readonly text: number;
  readonly from: number;
  readonly to: number;
  readonly prefix: string;
  readonly san: string;
  readonly number: number | null;
  readonly black: boolean | null;
  /** Nothing but a comma or an "and" stands between it and the one before, so it can follow that one. */
  readonly joins: boolean;
  /** "e4" alone is a square, unless it goes on from a move or somebody plays it. */
  readonly square: boolean;
}

const START: KnownLine = { start: START_FEN, moves: [] };

/** The positions of a line, from its start on, as far as its moves are legal. A line is played through once. */
const positions = new WeakMap<KnownLine, readonly string[]>();
export function positionsOf(line: KnownLine): readonly string[] {
  const known = positions.get(line);
  if (known) return known;
  const fens = [line.start];
  try {
    const chess = new Chess(line.start);
    for (const { uci } of line.moves) {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      fens.push(chess.fen());
    }
  } catch {
    // What comes after a move that is not legal is nowhere.
  }
  positions.set(line, fens);
  return fens;
}

/** The position a line ends in. */
export const endOfLine = (line: KnownLine): string => positionsOf(line).at(-1)!;

/** Where the pieces stand and whose move it is. */
const standing = (fen: string) => fen.split(' ', 2).join(' ');
/** Where a position comes up in a line. */
export function placeOf(line: KnownLine, fen: string): Place | null {
  const length = positionsOf(line).findIndex((one) => standing(one) === standing(fen));
  return length === -1 ? null : { line, length };
}

/** Twice the number of the first move of a line, and one more when it is Black's. */
function firstOf({ start }: KnownLine): number {
  const fields = start.split(' ');
  return (Number(fields[5]) || 1) * 2 + (fields[1] === 'b' ? 1 : 0);
}

function fits({ line, length }: Place, { number, black }: Mention): boolean {
  const half = firstOf(line) + length;
  return (number === null || Math.floor(half / 2) === number) && (black === null || (half % 2 === 1) === black);
}

/** The places of a line where a move can have been played, by its number and its side. */
function placesOf(line: KnownLine, move: Mention): readonly Place[] {
  if (move.number === null) return Array.from({ length: line.moves.length + 1 }, (_, length) => ({ line, length })).filter((place) => fits(place, move));
  // A number says which place it is, however long the line.
  const length = move.number * 2 + (move.black ? 1 : 0) - firstOf(line);
  return length >= 0 && length <= line.moves.length ? [{ line, length }] : [];
}

/** The line that ends in this move, played from a place where it is legal. */
function moveFrom({ line, length }: Place, san: string): KnownLine | null {
  const fens = positionsOf(line);
  const fen = fens[length];
  if (fen === undefined) return null;
  try {
    const { from, to, promotion = '', san: name, after } = new Chess(fen).move(san.replaceAll('0', 'O'));
    const next: KnownLine = { start: line.start, moves: [...line.moves.slice(0, length), { uci: `${from}${to}${promotion}`, san: name }] };
    positions.set(next, [...fens.slice(0, length + 1), after]);
    return next;
  } catch {
    return null;
  }
}

/** The moves tried from the places of a line, and what each came to. The words of an answer are read again with every piece that comes. */
const tries = new WeakMap<KnownLine, Map<string, KnownLine | null>>();
function play(place: Place, san: string): KnownLine | null {
  const tried = tries.get(place.line) ?? new Map<string, KnownLine | null>();
  tries.set(place.line, tried);
  const move = `${place.length} ${san}`;
  const known = tried.get(move);
  if (known !== undefined) return known;
  const next = moveFrom(place, san);
  tried.set(move, next);
  return next;
}

const last = (line: KnownLine): Place => ({ line, length: line.moves.length });
const follow = (line: KnownLine, move: Mention): KnownLine | null => (fits(last(line), move) ? play(last(line), move.san) : null);
const plain = (san: string) => san.replace(/[+#]$/, '').replaceAll('0', 'O');

function mentionsIn(texts: readonly string[]): readonly Mention[] {
  const found: Mention[] = [];
  /** What stands between a move and the one before it, which can be in the text before: a bold move is a text of its own. */
  let between = '';
  texts.forEach((text, index) => {
    let from = 0;
    for (const match of text.matchAll(MOVE)) {
      const [whole, number, dots, bare, san] = match as unknown as [string, string | undefined, string | undefined, string | undefined, string];
      between += text.slice(from, match.index);
      const numbered = number !== undefined || bare !== undefined;
      found.push({
        text: index,
        from: match.index,
        to: match.index + whole.length,
        prefix: whole.slice(0, whole.length - san.length).replace(/\s/g, ''),
        san,
        number: number === undefined ? null : Number(number),
        black: numbered ? (bare ?? dots) !== '.' : null,
        joins: found.length > 0 && JOINS.test(between),
        square: !numbered && PAWN_STEP.test(san) && !PLAYS.test(between),
      });
      from = match.index + whole.length;
      between = '';
    }
    between += text.slice(from);
  });
  return found;
}

export interface Read {
  /** The pieces of each text. */
  readonly pieces: readonly (readonly Piece[])[];
  /** The lines that the words themselves have played, the newest first. */
  readonly played: readonly KnownLine[];
}

/**
 * Finds the moves in words that stand one after another, so that "8.Nxe5 Bxd1 9.Bxf7+" goes on from move to move. `lines`
 * are what the words can be about, the likeliest first, and `at` is the position on the board then. A move is legal in many
 * positions, so it is the one from which most of the moves written after each other can be played.
 */
export function readMoves(texts: readonly string[], lines: readonly KnownLine[], at: Place | null = null): Read {
  const mentions = mentionsIn(texts);
  const played: KnownLine[] = [];

  /** Where a move can have been played, the likeliest first. */
  function placesFor(move: Mention): readonly Place[] {
    if (move.number === null && move.black === null) {
      // Without a number it is about the position on the board, or it is a move of one of the lines.
      const inLines = [...played, ...lines].map((line) => ({ line, length: line.moves.findIndex(({ san }) => plain(san) === plain(move.san)) }));
      return [...(at ? [at] : []), ...inLines.filter(({ length }) => length !== -1)];
    }
    const here = at && fits(at, move) ? [at] : [];
    return [...played.flatMap((line) => placesOf(line, move).toReversed()), ...here, ...[...lines, START].flatMap((line) => placesOf(line, move))];
  }

  function find(index: number): KnownLine | null {
    const move = mentions[index]!;
    const seen = new Set<string>();
    let best: KnownLine | null = null;
    let most = 0;
    for (const place of placesFor(move)) {
      const fen = positionsOf(place.line)[place.length];
      if (fen === undefined || seen.has(fen)) continue;
      seen.add(fen);
      const found = play(place, move.san);
      let count = 0;
      for (let line = found, next = index + 1; line; next += 1) {
        count += 1;
        line = mentions[next]?.joins ? follow(line, mentions[next]!) : null;
      }
      if (count > most) [best, most] = [found, count];
    }
    return best;
  }

  const pieces = texts.map((): Piece[] => []);
  const ends = texts.map(() => 0);
  const words = (text: number, to: number) => {
    if (to > ends[text]!) pieces[text]!.push({ kind: 'words', text: texts[text]!.slice(ends[text], to) });
  };
  let before: KnownLine | null = null;
  for (const [index, move] of mentions.entries()) {
    const from: KnownLine | null = move.joins ? before : null;
    const next: KnownLine | null = from && follow(from, move);
    before = next ?? (move.square && !from ? null : find(index));
    if (!before) continue;
    // It goes on with the newest line, which is one line still.
    if (next) played.shift();
    played.unshift(before);
    words(move.text, move.from);
    pieces[move.text]!.push({ kind: 'move', number: move.prefix, san: move.san, line: before });
    ends[move.text] = move.to;
  }
  texts.forEach((text, index) => words(index, text.length));
  return { pieces, played };
}

/**
 * The line that a question is about when it says all of it: "What is the idea behind 1.e4 e5 2.Nf3?" Null when the words
 * play no moves from the beginning of a game, or two lines that part.
 */
export function lineIn(text: string): KnownLine | null {
  const { played } = readMoves([text], []);
  const longest = played.reduce<KnownLine | null>((best, line) => (best && best.moves.length >= line.moves.length ? best : line), null);
  if (!longest || longest.moves.length < 2) return null;
  return played.every(({ moves }) => moves.every(({ uci }, index) => uci === longest.moves[index]!.uci)) ? longest : null;
}

const NEXT_MOVE = new RegExp(`^\\s+(?:${MOVE.source})`);

/**
 * The same words with every move said, for a screen reader: "knight takes f7". A square stays a square. The number is
 * said of a move that the words begin with, and among others it would drown the sentence.
 */
export const sayMoves = (text: string): string =>
  text.replace(MOVE, (whole, number: string | undefined, _dots, _bare, san: string, at: number) => {
    if (number === undefined && PAWN_STEP.test(san)) return whole;
    const rest = text.slice(at + whole.length);
    const [move, sign] = [sayMove(san.replace(/[+#]$/, '').replaceAll('0', 'O')), san.at(-1)];
    const ends = sign === '+' ? ' with check' : sign === '#' && !/^\s+(?:is |gives )?(?:check)?mates?\b/.test(rest) ? ', checkmate' : '';
    return `${number !== undefined && at === 0 ? `Move ${number}, ` : ''}${move}${ends}${NEXT_MOVE.test(rest) ? ',' : ''}`;
  });

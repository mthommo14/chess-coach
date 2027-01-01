// The two sides at a board: what they are called, what each of them has taken, and by how much one is ahead. Pure. What was
// taken comes from the positions of the game one after the other, so it is right for a game that was pasted and for one that
// began in the middle.
import type { AiGame, Color, GameReview } from '@/api/types';
import type { PieceCode } from '@/features/board/pieceSvgs';

import { plainName, plural } from '../format';
import { other, START_FEN, type Board } from '../store/model';
import { isAgainst, isTwo, opponentStep } from '../store/play';
import { setOf } from '../store/subjects';

export type Names = Readonly<Record<Color, string>>;

const named = (side: Color, mine: string, theirs: string): Names => (side === 'white' ? { white: mine, black: theirs } : { white: theirs, black: mine });

/** Whether two sides play here at all. It follows from the board alone, so that their places are there before their names. */
export const hasSides = (board: Board): boolean => !board.caption && (board.subject.kind === 'game' || board.subject.kind === 'ai' || isAgainst(board) || isTwo(board) || pastedOn(board) !== null || isPuzzle(board));

/** Until a set has been played through there is always a puzzle of it on the board. */
const isPuzzle = ({ subject }: Board): boolean => subject.kind === 'puzzles' && subject.session?.puzzle !== null;

const pastedOn = ({ subject }: Board): string | null => (subject.kind === 'play' ? subject.pasted : null);

/** Who a pasted game says that they are. One that it does not name is called by the colour. */
function writtenIn(pgn: string): Names {
  const name = (side: 'White' | 'Black') => {
    const found = plainName(new RegExp(`^\\[${side} "(.*)"\\]`, 'm').exec(pgn)?.[1] ?? '');
    return /^\?*$/.test(found) ? side : found;
  };
  return { white: name('White'), black: name('Black') };
}

/** What the two sides are called. Empty where that has yet to come. */
export function namesOf(board: Board, { review = null, ai = null }: { readonly review?: GameReview | null; readonly ai?: AiGame | null }): Names {
  const { subject, side } = board;
  if (subject.kind === 'ai') return ai?.id === subject.id ? { white: plainName(ai.white.name), black: plainName(ai.black.name) } : { white: '', black: '' };
  if (subject.kind === 'game') {
    const about = review?.id === subject.id ? review : null;
    const opponent = plainName(about?.opponent ?? subject.opponent ?? '');
    const players = about?.players ?? subject.players;
    if (!players) return named(about?.color ?? side, 'You', opponent);
    // "Morphy against Duke Karl", with White first.
    const [white = '', black = ''] = players.split(' against ').map(plainName);
    return { white, black };
  }
  if (subject.kind === 'puzzles') {
    if (!subject.session) return { white: '', black: '' };
    const game = subject.session.puzzle?.puzzle.game;
    return game ? named(game.my_color, 'You', plainName(game.opponent)) : { white: 'White', black: 'Black' };
  }
  const pasted = pastedOn(board);
  if (pasted !== null && !isAgainst(board)) return writtenIn(pasted);
  return isTwo(board) ? { white: 'White', black: 'Black' } : named(side, 'You', `Stockfish${opponentStep(board)}`);
}

const ORDER = 'QRBNP';
const WORTH: Readonly<Record<string, number>> = { Q: 9, R: 5, B: 3, N: 3, P: 1 };
const CALLED: Readonly<Record<string, string>> = { Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };

/** How many of each piece a side has. */
function countOf(fen: string, side: Color): Record<string, number> {
  const count: Record<string, number> = { Q: 0, R: 0, B: 0, N: 0, P: 0 };
  for (const letter of fen.split(' ')[0]!) {
    const piece = letter.toUpperCase();
    if (piece in count && (letter === piece) === (side === 'white')) count[piece]! += 1;
  }
  return count;
}

/**
 * The pieces that this side has taken on the way through these positions, the queen first. A pawn that became a queen was
 * not taken, and the queen that was taken before it is still gone.
 */
export function takenBy(side: Color, way: readonly string[]): readonly PieceCode[] {
  const them = other(side);
  const counts = way.map((fen) => countOf(fen, them));
  const gone: Record<string, number> = { Q: 0, R: 0, B: 0, N: 0, P: 0 };
  for (const [at, has] of counts.entries()) {
    const had = counts[at - 1] ?? has;
    const became = ['Q', 'R', 'B', 'N'].reduce((sum, piece) => sum + Math.max(0, has[piece]! - had[piece]!), 0);
    for (const piece of ORDER) gone[piece]! += Math.max(0, had[piece]! - has[piece]! - (piece === 'P' ? became : 0));
  }
  return [...ORDER].flatMap((piece) => Array.from({ length: gone[piece]! }, () => `${them[0]}${piece}` as PieceCode));
}

/**
 * The positions that led to the one on the board, from where the taking is counted. A puzzle of the library begins in the
 * middle of a game that nobody has seen, and so does a game that goes on from it. What lies over the board goes on from
 * where it was laid.
 */
export function wayHere(board: Board): readonly string[] {
  const { line, trial, show } = board;
  const lines = [line, ...(trial ? [trial.line] : []), ...(show ? [{ start: show.start, moves: show.steps, cursor: show.at }] : [])];
  return lines.reduce<readonly string[]>((before, { start, moves, cursor }, index) => {
    const at = before.lastIndexOf(start);
    // Only what is on top is looked at somewhere. It can have been laid over any position of what is under it.
    const end = index === lines.length - 1 ? cursor : moves.length;
    return [...before.slice(0, at < 0 ? 1 : at), start, ...moves.slice(0, end).map(({ fen }) => fen)];
  }, [setOf(board) ? START_FEN : line.start]);
}

/** Neither side has a queen, which is the first thing that is missed on a board nobody has seen before. */
export const queensAreOff = (fen: string): boolean => !/q/i.test(fen.split(' ')[0]!);

/** By how much this side is ahead, counted in pawns. Nothing where it is not. */
export function aheadBy(side: Color, fen: string): number {
  const worth = (of: Color) => Object.entries(countOf(fen, of)).reduce((sum, [piece, count]) => sum + count * WORTH[piece]!, 0);
  return Math.max(0, worth(side) - worth(other(side)));
}

/** "Has taken a rook and 2 pawns, 2 ahead", for who does not see the row of pieces. */
export function takenWords(taken: readonly PieceCode[], ahead: number): string {
  const kinds = [...new Set(taken.map((code) => code[1]!))].map((piece) => {
    const count = taken.filter((code) => code[1] === piece).length;
    return count === 1 ? `a ${CALLED[piece]}` : plural(count, CALLED[piece]!);
  });
  const last = kinds.pop();
  const words = last && `has taken ${kinds.length > 0 ? `${kinds.join(', ')} and ` : ''}${last}`;
  return [words, ahead > 0 && `${ahead} ahead`].filter(Boolean).join(', ');
}

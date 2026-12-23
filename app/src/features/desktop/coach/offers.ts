// The answers the app offers by itself, where the coach has offered none: what can come after a moment of a game or a
// puzzle, and two or three questions that fit what is on the board. Each is there because of a fact, and not because it
// often fits. Pure.
import { Chess, type Color as ChessColor, type Square } from 'chess.js';

import type { GameReview } from '@/api/types';
import type { TranscriptItem } from '@/features/chat/chatReducer';
import { isFinished } from '@/features/puzzle/puzzleMachine';

import { gradeOf, isBad, momentsOf } from '../reviewModel';
import { fenAt } from '../store/line';
import type { Board, Choice, Choices, GameSubject, PuzzlesSubject } from '../store/model';
import type { Known } from './told';

/** What pressing an answer does in the app. Without one its words go to the coach. */
export type Act =
  /** To this move of the game. */
  | { readonly kind: 'go'; readonly ply: number }
  /** Another go at this move of the game. */
  | { readonly kind: 'again'; readonly ply: number }
  /** The puzzles made from this game. */
  | { readonly kind: 'puzzles'; readonly game: string }
  /** Against Stockfish, from the position on the board. */
  | { readonly kind: 'play' }
  | { readonly kind: 'games' };

export interface Offer extends Choice {
  readonly act?: Act;
}

export interface Offers extends Choices {
  readonly options: readonly Offer[];
}

const say = (label: string, message = label): Offer => ({ label, message, detail: null, start: null });
const does = (label: string, act: Act): Offer => ({ ...say(label), act });

/** Whether the player has asked this about this position already. */
const wasAsked = (items: readonly TranscriptItem[], fen: string, words: string) => items.some((item) => item.kind === 'user' && item.text === words && item.board?.fen === fen);

function afterMoment({ id, toSee }: GameSubject, review: GameReview, ply: number, fen: string, items: readonly TranscriptItem[]): Offers | null {
  const moments = momentsOf(review);
  const next = moments.find((one) => one > ply);
  const at = moments.indexOf(ply);
  if (at === -1) {
    if (next === undefined) return null;
    return { prompt: null, options: [does(toSee.length === moments.length ? 'Show me the first moment' : 'Next moment', { kind: 'go', ply: next })] };
  }
  const move = review.moves[ply - 1]!;
  const bad = isBad(gradeOf(move));
  const why = bad ? 'Why is it bad?' : move.mark === 'brilliant' ? 'Why is it brilliant?' : 'Why is it good?';
  const last = next === undefined;
  return {
    prompt: moments.length === 1 ? null : `Moment ${at + 1} of ${moments.length}`,
    options: [
      ...(bad && move.by === 'you' ? [does('Let me try this one again', { kind: 'again', ply })] : []),
      ...(wasAsked(items, fen, why) ? [] : [say(why)]),
      ...(last ? [] : [does('Next moment', { kind: 'go', ply: next })]),
      ...(last && review.moves.some(({ puzzles }) => puzzles.length > 0) ? [does('Puzzles from this game', { kind: 'puzzles', game: id })] : []),
      ...(last ? [does('Play it on from here', { kind: 'play' }), does('Look at another game', { kind: 'games' })] : []),
    ],
  };
}

function afterPuzzle({ session }: PuzzlesSubject, fen: string, items: readonly TranscriptItem[]): Offers | null {
  const puzzle = session?.puzzle;
  if (!puzzle || !isFinished(puzzle) || puzzle.phase === 'skipped') return null;
  const why = puzzle.puzzle.brilliant ? 'Why is it brilliant?' : 'Why does it work?';
  return { prompt: null, options: [...(wasAsked(items, fen, why) ? [] : [say(why)]), say('Three more like it')] };
}

/** What the app offers on this board, until something is said. Null when there is nothing to add. */
export function offersOf(board: Board, { review }: Known, items: readonly TranscriptItem[]): Offers | null {
  const { subject } = board;
  if (board.trial || board.show || board.retry !== null) return null;
  const fen = fenAt(board.line);
  if (subject.kind === 'game') return review?.analysed && subject.ready ? afterMoment(subject, review, board.line.cursor, fen, items) : null;
  if (subject.kind === 'puzzles') return afterPuzzle(subject, fen, items);
  if (items.length > 0 || (subject.kind !== 'ai' && subject.kind !== 'play') || (subject.kind === 'play' && board.line.moves.length > 0)) return null;
  const questions = questionsAbout(fen, board.side);
  return questions.length === 0 ? null : { prompt: null, options: questions.map((words) => say(words)) };
}

// ---------- a position ----------

const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;
const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 } as const;

/** Two or three questions that fit a position, seen from the player's side. None for the start of a game or its end. */
export function questionsAbout(fen: string, side: 'white' | 'black'): readonly string[] {
  const chess = new Chess(fen);
  if (chess.isGameOver() || chess.moves().length === 0) return [];
  const mine: ChessColor = side === 'white' ? 'w' : 'b';
  const theirs: ChessColor = mine === 'w' ? 'b' : 'w';
  const myMove = chess.turn() === mine;
  const pieces = chess.board().flat().flatMap((piece) => (piece ? [piece] : []));
  if (pieces.length === 32 && chess.moveNumber() === 1 && chess.turn() === 'w') return [];
  const hangs = (square: Square, by: ChessColor, owner: ChessColor) => chess.attackers(square, by).length > 0 && chess.attackers(square, owner).length === 0;
  const dearest = (owner: ChessColor, by: ChessColor) => pieces.filter(({ color, type, square }) => color === owner && type !== 'k' && hangs(square, by, owner)).sort((a, b) => WORTH[b.type] - WORTH[a.type])[0];
  const loose = dearest(mine, theirs);
  const free = dearest(theirs, mine);
  const others = theirs === 'w' ? 'White' : 'Black';
  const found = [
    chess.isCheck() && myMove ? 'What is the best way out of check?' : null,
    loose ? `Is my ${NAMES[loose.type]} on ${loose.square} in danger?` : null,
    free && myMove && !chess.isCheck() ? `Can I take the ${NAMES[free.type]} on ${free.square}?` : null,
    myMove && chess.moves().some((san) => san.startsWith('O-O')) ? 'Should I castle now?' : null,
    pieces.length <= 7 ? 'Is this ending won?' : 'Who is better, and why?',
    myMove ? 'What is my plan here?' : `What does ${others} want here?`,
  ];
  return found.filter((words) => words !== null).slice(0, 3);
}

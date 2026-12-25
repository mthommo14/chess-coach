// What the pill says between its buttons: the move that is on the board, where a game is gone through, and else what goes on
// there. The words are those of store/status.ts, and nothing is worked out a second time. Pure.
import type { AiGame, GameReview } from '@/api/types';

import type { Control } from '../board/controlTable';
import { gradesFor } from '../board/plies';
import { gradeOf, isColoured, worthMarking, type Grade } from '../reviewModel';
import { nameAt } from '../store/line';
import type { Board } from '../store/model';
import { isAgainst, isGame, owesMove, warningOf } from '../store/play';
import { NO_STOCKFISH, saidInPuzzle, SHOWING, type Strip } from '../store/status';

export type PillWords =
  /** "20.Ne2??", all of it in the colour of its grade where it is `bad`, and else only the sign. */
  | { readonly kind: 'move'; readonly number: string; readonly san: string; readonly grade: Grade | null; readonly bad: boolean }
  /** Before the first move of a game. It takes the place of a move, so that the steps beside it are where they will be. */
  | { readonly kind: 'start' }
  /** `among` is all that is said there from move to move. There is room for the longest of it, so that no button goes to and fro. */
  | { readonly kind: 'words'; readonly text: string; readonly among?: readonly string[]; /** The same where there is no room for it. */ readonly short?: string };

const YOUR_MOVE = 'Your move';
const thinks = (name: string) => `${name} is thinking`;
/** The frame round the board and the button that pauses say it too, so under a small board it need not be a sentence. */
const SHORT: Readonly<Record<string, string>> = { [SHOWING]: 'Showing you' };
const says = (text: string, among: readonly string[] = []): PillWords => ({ kind: 'words', text, ...(among.length > 0 ? { among } : {}), ...(SHORT[text] ? { short: SHORT[text] } : {}) });
const isThinking = ({ right }: Strip) => right !== null && right !== 'engine' && right.says === 'thinking';

/** What stays whole where there is little room for it: each sentence, and the "White" of "White to move", which says the same alone. */
export const wholesOf = (text: string): readonly string[] => text.match(/\b(?:White|Black)(?= to (?:move|play)\b)|\S.*?(?:[.?!](?=\s)|$)/g) ?? [];

/** Boards whose moves are gone along by hand, with nothing asked and nothing shown on them. A puzzle is one while somebody looks back from it. */
const goesAlong = ({ subject, line, show, trial, retry, caption }: Board, controls: readonly Control[]) =>
  !show && !trial && !caption && retry === null && subject.kind !== 'walk' && (subject.kind !== 'puzzles' || line.cursor < line.moves.length) && controls.some(({ act }) => act === 'on');

/** `asked` is whether the question about a piece that can be taken is in sight, with its answers: then it is not said here too. */
export function pillWords(board: Board, strip: Strip, controls: readonly Control[], { review = null, ai = null, asked = false }: { readonly review?: GameReview | null; readonly ai?: AiGame | null; readonly asked?: boolean } = {}): PillWords {
  const { subject, line, show, trial } = board;
  const last = line.cursor === line.moves.length;
  if (asked && last && !show && !trial && warningOf(board)) return says('Stockfish waits', [YOUR_MOVE, thinks('Stockfish')]);
  // In a game that is being played the strip has the name of the other side, which says nothing of what goes on.
  if (!show && !trial && last && strip.side !== null) {
    if (strip.right === NO_STOCKFISH) return says(NO_STOCKFISH.says);
    if (isAgainst(board) && isGame(board)) return says(owesMove(board) ? thinks('Stockfish') : YOUR_MOVE, [YOUR_MOVE, thinks('Stockfish')]);
    const sides = ai ? [ai.white.name, ai.black.name].map((name) => (name === 'You' ? YOUR_MOVE : thinks(name))) : [];
    if (isThinking(strip)) return says(thinks(strip.left), sides);
    if (subject.kind === 'ai' && subject.status === 'your_move') return says(strip.left, sides);
  }
  const live = last && subject.kind === 'ai' && subject.status !== 'done';
  const move = line.moves[line.cursor - 1];
  if (live || !goesAlong(board, controls)) return says(strip.left, show || trial ? [] : saidInPuzzle(board));
  if (!move) return line.moves.length > 0 && (subject.kind === 'game' || subject.kind === 'ai' || subject.kind === 'puzzles') ? { kind: 'start' } : says(strip.left);
  const labels = (ai?.moves ?? []).map(({ label }): Grade | null => (label ? gradeOf({ label, mark: null }) : null));
  const mark = gradesFor(board, review, labels)(line.cursor - 1);
  // The good move of a puzzle is its last one, and there the words are those of the puzzle.
  const grade = mark === 'good-move' ? null : mark;
  return { kind: 'move', number: nameAt(line, line.cursor)!.slice(0, -move.san.length), san: move.san, grade: grade && worthMarking(grade) ? grade : null, bad: grade !== null && isColoured(grade) };
}

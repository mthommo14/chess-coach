// What the buttons under the board do. Which buttons there are is a table of its own (board/controlTable.ts).
import type { GameReview, ReviewMove } from '@/api/types';

import type { Act, Facts } from '../board/controlTable';
import { goOnAfterSet } from '../coach/doing';
import { gradeOf, isBad } from '../reviewModel';
import { canStep } from '../store/line';
import { other, type Board, type LibraryView } from '../store/model';
import { isAgainst, isTwo, playEnding } from '../store/play';
import { wayBack } from '../store/status';
import { choicesNow, phaseOf } from '../store/walk';
import { workspace } from '../store/workspace';
import {
  choose,
  endAiGame,
  findBetter,
  goBack,
  goOn,
  goThroughIt,
  hint,
  keepPlaying,
  nextPuzzle,
  pause,
  playAgain,
  resign,
  showMe,
  skip,
  stepBy,
  takeBack,
  takePieces,
  takeSide,
  toEnd,
  toStart,
  tryAgain,
  visit,
} from './actions';
import { readAgain } from './data';

/** The page with more of what a board is about. */
const PAGES: Readonly<Record<Board['subject']['kind'], LibraryView>> = { game: 'games', play: 'games', puzzles: 'puzzles', lesson: 'lessons', walk: 'lessons', ai: 'ai', note: 'encyclopedia' };

const DOES: Record<Act, () => void> = {
  start: toStart,
  back: () => stepBy(-1),
  on: () => stepBy(1),
  end: toEnd,
  now: toEnd,
  pause,
  stop: pause,
  goOn,
  play: goOn,
  take: takePieces,
  leave: goBack,
  hint,
  show: showMe,
  skip,
  keep: keepPlaying,
  better: findBetter,
  next: nextPuzzle,
  again: tryAgain,
  takeBack,
  resign,
  playAgain: () => playAgain(),
  otherColour: () => playAgain(other(workspace.onShow().side)),
  through: () => void goThroughIt(),
  close: endAiGame,
  white: () => void takeSide('white'),
  black: () => void takeSide('black'),
  others: () => visit(PAGES[workspace.onShow().subject.kind]),
  reload: () => readAgain(workspace.onShow()),
  follow: () => {
    if (workspace.onShow().subject.kind === 'puzzles') return goOnAfterSet();
    const first = choicesNow(workspace.active())?.options[0];
    if (first) choose(first);
  },
};

export const act = (one: Act) => DOES[one]();

/** In a lesson the end of a step leads to the next one, and its start to the one before. */
function stepsOf(board: Board): Facts['can'] {
  const can = { back: canStep(board, -1), on: canStep(board, 1) };
  const { subject, trial, show } = board;
  if (subject.kind !== 'walk' || trial || show || !subject.walk) return can;
  const { walk } = subject;
  const phase = phaseOf(board);
  return {
    back: can.back || walk.step > 1 || walk.part !== walk.parts[0]?.id,
    on: can.on || (phase !== 'asking' && phase !== 'looking' && phase !== 'done'),
    start: can.back,
    end: can.on,
  };
}

export function factsOf(board: Board, review: GameReview | null, gone: boolean, failed: boolean, down = false, follows: Facts['follows'] = null): Facts {
  const { subject, line, retry, trial, show } = board;
  const moves = subject.kind === 'game' && review?.id === subject.id && retry === null && !trial && !show ? review.moves : [];
  const isSlip = (move: ReviewMove | undefined) => move?.by === 'you' && isBad(gradeOf(move));
  return {
    phase: phaseOf(board),
    follows,
    back: wayBack(board),
    can: stepsOf(board),
    over: (isAgainst(board) || isTwo(board)) && playEnding(board) !== null,
    graded: isSlip(moves[line.cursor - 1]),
    slips: moves.some(isSlip),
    playing: board.runs,
    gone,
    failed,
    down,
  };
}

/** What the scoresheet says of a puzzle: whose game it is from, how it came about, and what is no longer on the board. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import type { Puzzle, PuzzleSet } from '@/api/types';
import { sessionAt } from '@/features/puzzle/session';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import { fenAt, lineFrom, step } from '../store/line';
import { START_FEN } from '../store/model';
import { actOnPuzzle, setBoard, withPuzzle } from '../store/subjects';
import { workspace } from '../store/workspace';
import { Scoresheet } from './Scoresheet';

// A made-up game in which the queens come off on d8, and a knight is left standing there.
const MOVES = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'd2d4', 'd7d6', 'd4e5', 'd6e5', 'd1d8', 'c6d8'] as const;
const positionAfter = (plies: number) => fenAt({ ...lineFrom(START_FEN, MOVES.slice(0, plies).map((uci) => ({ uci })), 'me'), cursor: plies });
const PUZZLE = {
  id: 'mine:1:11:safe_move',
  source: 'mine',
  kind: 'safe_move',
  flavour: 'safe_move',
  fen: positionAfter(10),
  orientation: 'white',
  lead_in: { uci: 'c6d8', san: 'Nxd8' },
  fen_before_lead_in: positionAfter(9),
  game_so_far: { start_fen: START_FEN, moves: MOVES.slice(0, 9) },
  solution: [],
  acceptable: [{ uci: 'f3e5', san: 'Nxe5', win: 68 }],
  themes: ['opening'],
  rating: null,
  game: { id: '1', url: null, ended_at: '2026-11-12T10:41:00Z', opponent: 'example_friend', opponent_rating: 1150, my_color: 'white', move_no: 6 },
  brilliant: null,
} as unknown as Puzzle;
const SET = { id: 'set_1', title: 'Free pieces', count: 2, solved_first_try: 0, puzzles: [PUZZLE, { ...PUZZLE, id: 'mine:2:11:safe_move' }] } as unknown as PuzzleSet;

let page: Drawn;
beforeEach(() => {
  globalThis.fetch = () => new Promise(() => undefined);
  const board = actOnPuzzle(withPuzzle(setBoard('b1', 'set_1'), sessionAt({ set: SET, progress: EMPTY_PROGRESS }, 0, 0)), { type: 'lead_in_played', now: 1 });
  workspace.changeThread((thread) => ({ ...thread, boards: [board], active: board.id }));
  page = draw(<Scoresheet />);
});
afterEach(() => page.end());

const words = () => page.box.querySelector('.count > :not(:first-child)');
const sides = () => [...page.box.querySelectorAll('.side-line')].map((one) => [one.querySelector('b')!.textContent, one.querySelector('.sr-only')?.textContent]);
const moves = () => [...page.box.querySelectorAll('.moves .ply')].map((one) => one.textContent);

test('a puzzle from a game of the player has that game, who they were in it and what was taken', () => {
  expect(moves()).toHaveLength(10);
  expect(sides()).toEqual([
    ['example_friend', 'has taken a queen and a pawn'],
    ['You', 'has taken a queen and a pawn'],
  ]);
  expect(words()?.textContent).toBe('Queens are off');
  expect(words()?.className).toBe('');
});

test('at an earlier move the words are out of sight and keep their place, because there the queens are on', () => {
  const back = () => doing(() => workspace.changeThread((thread) => ({ ...thread, boards: thread.boards.map((board) => step(board, -1)) })));
  // White's queen stands on d8, where it has taken the other one, and before that neither was gone.
  back();
  expect(words()?.className).toBe('not-yet');
  back();
  expect(words()?.className).toBe('not-yet');
  expect(words()?.className).toBe('not-yet');
  expect(sides()).toEqual([
    ['example_friend', 'has taken a pawn'],
    ['You', 'has taken a pawn'],
  ]);
});

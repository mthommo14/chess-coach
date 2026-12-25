import type { Puzzle, PuzzleSet } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../../dev/fixtures/puzzles.json';

import { boardForCoach } from './forCoach';
import type { Board } from './model';
import { move } from './moves';
import { actOnPuzzle, setBoard, setLoaded } from './subjects';

const FORK = (fixtures as unknown as Puzzle[]).find((one) => one.id === 'mine:143211223344:21:missed_chance')!; // Ne7+ Kh8 Nxc8
const SET = { id: 's1', title: 'My games', count: 1, attempted: 0, puzzles: [FORK] } as unknown as PuzzleSet;
const opened = () => actOnPuzzle(setLoaded(setBoard('p', 's1'), SET, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });
const weighed = (board: Board, after: number) => actOnPuzzle(board, { type: 'weighed', chances: { before: 50, best: 85, after }, reply: 'd8c7', now: 1 });
const told = (board: Board) => boardForCoach(board).puzzle!;

test('the coach is told which move was called good, until the puzzle is over or another move is tried', () => {
  const good_move = { fen: FORK.fen, uci: 'd5f6', san: 'Nxf6+' };
  const tried = move(opened(), 'd5f6', 0);
  expect(told(opened())).not.toHaveProperty('good_move');
  expect(told(tried)).not.toHaveProperty('good_move');

  // The app says that it is good, and asks how to go on.
  const choosing = weighed(tried, 60);
  expect(told(choosing)).toMatchObject({ status: 'solving', good_move });
  expect(boardForCoach(choosing).moves.at(-1)).toEqual({ uci: 'd5f6', san: 'Nxf6+', by: 'me' });
  const looking = actOnPuzzle(choosing, { type: 'better' });
  expect(told(looking)).toMatchObject({ status: 'solving', good_move });

  const next = move(looking, 'd5c7', 2);
  expect(told(next)).not.toHaveProperty('good_move');
  expect(told(weighed(next, 20))).not.toHaveProperty('good_move');
  expect(told(actOnPuzzle(choosing, { type: 'keep', now: 2 }))).toMatchObject({ status: 'good' });
  expect(told(actOnPuzzle(choosing, { type: 'keep', now: 2 }))).not.toHaveProperty('good_move');
});

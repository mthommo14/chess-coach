import type { GameReview, Puzzle, PuzzleSet } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../dev/fixtures/puzzles.json';

import { freeBoard, START_FEN } from './store/model';
import { gameBoard, gameLoaded, setBoard, setLoaded } from './store/subjects';
import { wrongOn } from './wrong';

const PUZZLE = (fixtures as unknown as Puzzle[])[0]!;
const SET = { id: 's1', title: 'My games', count: 1, attempted: 0, puzzles: [PUZZLE] } as unknown as PuzzleSet;

const REVIEW = {
  id: 'g1', analysed: true, time_class: 'rapid', outcome: 'lost', color: 'white', opponent: 'example_friend', players: null, start_fen: START_FEN, line: [], ended_at: '2026-12-20T10:00:00Z', moments: [],
  moves: [
    { uci: 'e2e4', san: 'e4', by: 'you', label: 'Good' },
    { uci: 'e7e5', san: 'e5', by: 'opponent', label: 'Good' },
    { uci: 'd1h5', san: 'Qh5', by: 'you', label: 'Mistake' },
  ].map((one, index) => ({ ...one, mark: null, stop: false, ply: index + 1, fen_before: index === 0 ? START_FEN : '' })),
} as unknown as GameReview;
const at = (ply: number) => gameLoaded(gameBoard('g', REVIEW), REVIEW, ply);

test('a puzzle is named with the set it was opened from', () => {
  const board = setLoaded(setBoard('p', 's1'), SET, EMPTY_PROGRESS, 0);
  expect(wrongOn(board, null)?.about).toEqual({ kind: 'puzzle', set_id: 's1', puzzle_id: PUZZLE.id });
});

test('a label is that of the move on the board', () => {
  expect(wrongOn(at(3), REVIEW)).toEqual({ about: { kind: 'label', game_id: 'g1', ply: 3 }, move: '2.Qh5', name: 'Mistake' });
});

test('there is nothing to say it of before the first move, without a review or on an empty board', () => {
  expect(wrongOn(at(0), REVIEW)).toBeNull();
  expect(wrongOn(at(3), null)).toBeNull();
  expect(wrongOn(at(3), { ...REVIEW, id: 'another' })).toBeNull();
  expect(wrongOn(freeBoard('f'), null)).toBeNull();
});

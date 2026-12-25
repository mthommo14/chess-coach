/** What is drawn on the board while a part of it is still on its way. */
import { doing, draw, type Drawn } from '../../../../dev/fake-page';

import fixtures from '../../../../dev/fixtures/puzzles.json';

import type { Puzzle, PuzzleSet, WrongMoveAnswer } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import { missKey } from '../drive/data';
import { provide } from '../resource';
import { move } from '../store/moves';
import { actOnPuzzle, setBoard, setLoaded } from '../store/subjects';
import { workspace } from '../store/workspace';
import { Stage } from './Stage';

const FORK = (fixtures as unknown as Puzzle[]).find((one) => one.id === 'mine:143211223344:21:missed_chance')!; // White: Ne7+ Kh8 Nxc8
const SET = { id: 's1', title: 'My games', count: 1, attempted: 0, puzzles: [FORK] } as unknown as PuzzleSet;

let page: Drawn;
beforeEach(() => {
  jest.useFakeTimers();
  globalThis.fetch = () => new Promise(() => undefined);
  const opened = actOnPuzzle(setLoaded(setBoard('p', 's1'), SET, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 });
  // The browser's Stockfish answers with the pawn.
  doing(() => workspace.change((board) => ({ ...actOnPuzzle(move(opened, 'd5f6', 0), { type: 'weighed', chances: { before: 52, best: 84, after: 20 }, reply: 'g7f6', now: 1 }), id: board.id })));
  page = draw(<Stage size={480} names={null} bar={null} name={null} />);
});
afterEach(() => {
  page.end();
  jest.useRealTimers();
});

/** From where to where the red arrows go. */
const reds = () => [...page.box.querySelectorAll('.arrow.bad .shaft')].map((shaft) => shaft.getAttribute('d'));

test('the arrow of what punishes a try is the one that the words speak of, or after a while the one of the Stockfish here', () => {
  expect(page.box.querySelector('.badge.blunder')).not.toBeNull();
  expect(reds()).toEqual([]);
  doing(() => void jest.advanceTimersByTime(3900));
  expect(reds()).toEqual([]);
  doing(() => void jest.advanceTimersByTime(200));
  const [own] = reds();
  expect(own).toBeDefined();
  // The server came late and names another.
  doing(() => provide(missKey({ fen: FORK.fen, uci: 'd5f6' }), { uci: 'd5f6', san: 'Nxf6+', comment: '', line: [{ uci: 'd5f6' }, { uci: 'g8h8' }] } as unknown as WrongMoveAnswer));
  expect(reds()).toHaveLength(1);
  expect(reds()).not.toEqual([own]);
});

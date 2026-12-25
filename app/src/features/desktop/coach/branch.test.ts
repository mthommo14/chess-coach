import { extend } from '../store/line';
import { freeBoard, START_FEN, type Line, type Show, type Trial } from '../store/model';
import { branchOf, placeInOwn } from './branch';

const line = (...ucis: string[]): Line => ucis.reduce((so, uci) => extend(so, uci, 'me')!, { start: START_FEN, moves: [], cursor: 0 } as Line);
const from = (start: string, ...ucis: string[]): Line => ucis.reduce((so, uci) => extend(so, uci, 'me')!, { start, moves: [], cursor: 0 } as Line);
const played = line('e2e4', 'e7e5', 'g1f3');
const after = (ply: number) => played.moves[ply - 1]!.fen;
const shown = (start: string, ucis: string[], set: Partial<Show> = {}): Show => {
  const { moves } = from(start, ...ucis);
  return { kind: 'line', start, steps: moves.map(({ uci, san, fen }) => ({ uci, san, fen })), at: moves.length, until: moves.length, playing: false, event: null, ...set } as unknown as Show;
};
const tried = (start: string, ...ucis: string[]) => ({ line: from(start, ...ucis) }) as unknown as Trial;

test('without anything over them the moves have no branch', () => {
  expect(branchOf(freeBoard('b', { line: played }))).toBeNull();
  expect(branchOf(freeBoard('b', { line: played, trial: tried(after(3)) }))).toBeNull();
});

test('what the coach shows stands under the move that it leaves from', () => {
  const show = shown(after(2), ['b1c3', 'g8f6'], { at: 1 });
  expect(branchOf(freeBoard('b', { line: played, show }))).toMatchObject({ from: 2, at: 1, moves: [{ san: 'Nc3' }, { san: 'Nf6' }], point: null });
});

test('moves of the board itself that the coach shows are not there twice: the place in them goes on', () => {
  const show = shown(after(1), ['e7e5', 'g1f3'], { at: 1 });
  const board = freeBoard('b', { line: { ...played, cursor: 3 }, show });
  expect([branchOf(board), placeInOwn(board)]).toEqual([null, { cursor: 2, point: null }]);
  expect(placeInOwn({ ...board, show: { ...show, until: 1 } })).toEqual({ cursor: 2, point: 2 });
  // One other move, or one more than the board has, and it is a line of its own.
  for (const moves of [['e7e5', 'b1c3'], ['e7e5', 'g1f3', 'b8c6']]) {
    const other = freeBoard('b', { line: played, show: shown(after(1), moves) });
    expect([branchOf(other)?.from, placeInOwn(other)]).toEqual([1, null]);
  }
});

test('the move that a line is shown for has a mark, where more comes after it', () => {
  const show = shown(after(2), ['b1c3', 'g8f6'], { until: 1 });
  expect(branchOf(freeBoard('b', { line: played, show }))!.point).toBe(1);
});

test('what begins somewhere else stands under the move on the board', () => {
  const show = shown('8/8/8/4k3/8/4K3/4P3/8 w - - 0 1', ['e3d3']);
  expect(branchOf(freeBoard('b', { line: { ...played, cursor: 1 }, show }))!.from).toBe(1);
});

test('what is tried stands under the move it was tried after, and another try at a move before that move', () => {
  const trial = tried(after(2), 'f1c4');
  expect(branchOf(freeBoard('b', { line: played, trial }))).toMatchObject({ from: 2, at: 1, moves: [{ san: 'Bc4' }] });
  expect(branchOf(freeBoard('b', { line: played, trial, retry: 3 }))!.from).toBe(2);
});

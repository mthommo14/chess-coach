import { makeShow, startShow } from '../store/layers';
import { freeBoard, START_FEN, type Board, type Workspace } from '../store/model';
import { move } from '../store/moves';
import { addBoard, boardOnShow, changeBoard, lookAt, newWorkspace, openLibrary } from '../store/threads';
import { goesAlong, sightOf, staysUp } from './raised';

const space = newWorkspace('a', 'a-b', 1);
const change = (at: Workspace, how: (board: Board) => Board) => changeBoard(at, boardOnShow(at).id, how);
const demo = makeShow({ kind: 'line', title: 'A line', start: START_FEN, steps: [{ uci: 'e2e4', by: 'coach' }], event: 'e1' } as unknown as Parameters<typeof makeShow>[0], true);

describe('the sheet over the board comes down for what is put on it', () => {
  const up = sightOf(space);

  test('a move, another board and another place', () => {
    expect(staysUp(up, change(space, (board) => ({ ...board, drawn: null })))).toBe(true);
    expect(staysUp(up, change(space, (board) => move(board, 'e2e4', 2)))).toBe(false);
    expect(staysUp(up, addBoard(space, 'a', freeBoard('other')))).toBe(false);
    expect(staysUp(up, openLibrary(space, 'games'))).toBe(false);
  });

  test('what a page of the library shows beside its words leaves it up', () => {
    const page = lookAt(openLibrary(space, 'encyclopedia'), [freeBoard('one')]);
    expect(staysUp(sightOf(page), lookAt(page, [freeBoard('two')]))).toBe(true);
  });

  test('moves that come by themselves leave it up, and what begins with them does not', () => {
    const runs = change(space, (board) => ({ ...board, runs: true }));
    expect(staysUp(sightOf(runs), change(runs, (board) => move(board, 'e2e4', 2)))).toBe(true);
    const shown = change(space, (board) => startShow(board, demo));
    expect(staysUp(up, shown)).toBe(false);
    expect(staysUp(sightOf(shown), change(shown, (board) => ({ ...board, show: { ...demo, at: 1 } })))).toBe(true);
  });
});

test('a finger that goes far or fast takes the sheet along, and one that turns back does not', () => {
  expect(goesAlong(60, 0)).toBe(true);
  expect(goesAlong(20, 0)).toBe(false);
  expect(goesAlong(20, 1)).toBe(true);
  expect(goesAlong(200, -1)).toBe(false);
  expect(goesAlong(0, 2)).toBe(false);
});

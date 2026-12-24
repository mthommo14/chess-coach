import '../../../../../dev/fake-page';

import { planOf, UNMOVED } from '../../geometry';
import { move } from '../../store/moves';
import { positionBoard } from '../../store/play';
import { closeThread, newThread, openLibrary, openSubject, openThread, renameThread, reopenThread } from '../../store/threads';
import { workspace } from '../../store/workspace';
import { table } from '../table/things';
import { back } from './back';

/** Endings with a king and one pawn. The same one twice would be one thread. */
const ending = (pawn: string) => `8/8/4k3/8/8/4K3/${pawn}/8 w - - 0 1`;
const FRESH = { thread: 'fresh', board: 'fresh-b' };
/** Opens an ending in a thread, plays a move in it, and gives the thread. */
function begin(pawn: string): string {
  workspace.update((space) => openSubject(space, `t-${pawn}`, [positionBoard(`b-${pawn}`, ending(pawn))], 1));
  workspace.change((board) => move(board, 'e3d3', 1));
  return workspace.active().id;
}

let other: string;
let open: string;
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(table, 'plan').mockReturnValue(planOf({ width: 1440, height: 900 }, {}, UNMOVED));
  other = begin('4P3');
  open = begin('3P4');
  back.open();
});
afterEach(() => {
  back.close();
  jest.runAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('everything is looked at until another thread or a page is opened', () => {
  expect(back.now()).not.toBeNull();
  workspace.update((space) => openThread(space, other));
  expect(back.now()).toBeNull();
  back.open();
  workspace.update((space) => openLibrary(space, 'games'));
  expect(back.now()).toBeNull();
});

test('what is opened from a new thread takes its place, and is looked at too', () => {
  back.close();
  workspace.update((space) => newThread(space, FRESH, 2));
  back.open();
  workspace.update((space) => renameThread(space, space.active, 'Monday'));
  expect(back.now()).not.toBeNull();
  workspace.update((space) => renameThread(space, space.active, ''));
  const { id } = workspace.active();
  begin('5P2');
  expect(workspace.active().id).toBe(id);
  expect(back.now()).toBeNull();
});

test('deleting the open thread leads nowhere, and neither does taking that back', () => {
  workspace.update((space) => closeThread(space, open, FRESH, 2));
  expect(workspace.active().id).not.toBe(open);
  expect(back.now()).not.toBeNull();
  workspace.update((space) => reopenThread(space, open));
  expect(workspace.active().id).toBe(open);
  expect(back.now()).not.toBeNull();
  workspace.update((space) => openThread(space, other));
  expect(back.now()).toBeNull();
});

test('what is typed is there until everything has gone', () => {
  back.type('end');
  back.close();
  expect(back.typed()).toBe('end');
  jest.runAllTimers();
  expect(back.typed()).toBe('');
  expect(back.drawn()).toBeNull();
});

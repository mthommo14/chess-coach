import type { ChatSummary } from '@/api/types';

import { hangingBeside, hangingFirst, hangingOf } from './hanging';
import { freeBoard, type Workspace } from './model';
import { move } from './moves';
import { gameBoard, setBoard } from './subjects';
import { addBoard, hangAt, hangThread, makeThread, newWorkspace, openLibrary, PUT_AWAY, showBoard } from './threads';

const NOW = new Date('2026-12-24T10:00:00Z');
const at = (hour: number) => Date.parse(`2026-12-23T${hour}:00:00Z`);
const game = gameBoard('g', { id: '1', outcome: 'lost', color: 'black', opponent: 'example_friend', ended_at: '2026-12-20T10:00:00Z' });

/** Three threads, `c` on show, and a conversation that only the server has. */
function space(): Workspace {
  const threads = [
    makeThread('a', 'blue', [setBoard('s', 'set', 'Forks')], { used: at(10) }),
    makeThread('b', 'teal', [game, move(freeBoard('try'), 'e2e4', 0)], { used: at(12) }),
    makeThread('c', 'plum', [freeBoard('free')], { used: at(11) }),
  ];
  const known = [{ session_id: 'far', name: null, message: 'What is a fork?', color: null, about: null, board: null, status: 'idle', used_at: '2026-12-23T11:30:00Z' }] as unknown as ChatSummary[];
  return { ...newWorkspace('x', 'x-b', 0), threads, active: 'c', known };
}
const ids = (now: Workspace) => hangingOf(now, NOW).map((thread) => thread.id);

test('the open thread hangs first and the others by when they were used, with those only the server knows', () => {
  expect(ids(space())).toEqual(['c', 'b', 'far', 'a']);
});

test('a thread that nothing has happened in is there while it is open, and leaves nothing behind', () => {
  const with_ = { ...space(), threads: [...space().threads, makeThread('new', 'teal', [freeBoard('blank')], { used: at(13) })] };
  expect(ids(with_)).toEqual(['c', 'b', 'far', 'a']);
  expect(ids({ ...with_, active: 'new' })).toEqual(['new', 'b', 'far', 'a']);
});

test('every board of a thread has its name, what it is about and its position', () => {
  const [, b, far] = hangingOf(space(), NOW);
  expect(b).toMatchObject({ title: 'Lost to example_friend', about: 'Game, 20 December', active: 'g' });
  expect(b!.boards).toMatchObject([
    { id: 'g', name: 'The game', flip: true, last: null },
    { id: 'try', name: 'Against Stockfish', about: 'Move 1', flip: false, last: 'e2e4' },
  ]);
  expect(far).toMatchObject({ title: 'What is a fork?', active: 'far', boards: [{ id: 'far', name: 'What is a fork?' }] });
  // The board that was on show last is the one that comes forward.
  expect(hangingOf(showBoard(space(), 'try'), NOW)[1]!.active).toBe('try');
});

test('a thread hangs where a hand has put it, and one that was put away is only among all of them', () => {
  const [, b, far] = hangingOf(space(), NOW);
  expect(ids(hangThread(space(), 'a', b!.hangs, far!.hangs))).toEqual(['c', 'b', 'a', 'far']);
  const away = hangAt(space(), 'b', PUT_AWAY);
  expect(ids(away)).toEqual(['c', 'far', 'a', 'b']);
  expect(hangingBeside(away, NOW).map((thread) => thread.id)).toEqual(['far', 'a']);
});

test('the one board of the open thread has the name of that, and the names of the boards come with a second one', () => {
  const names = (now: Workspace) => hangingFirst(now, NOW).map((board) => board.name);
  const lost = { ...space(), threads: [makeThread('b', 'teal', [game], { used: at(12) })], active: 'b' };
  expect(names(lost)).toEqual(['Lost to example_friend']);
  expect(names(addBoard(lost, 'b', move(freeBoard('try'), 'e2e4', 0)))).toEqual(['The game', 'Against Stockfish']);
});

test('over a page the open thread hangs with the others, as the way back to it', () => {
  expect(hangingBeside(space(), NOW).map((thread) => thread.id)).toEqual(['b', 'far', 'a']);
  expect(hangingBeside(openLibrary(space(), 'games'), NOW).map((thread) => thread.id)).toEqual(['c', 'b', 'far', 'a']);
  expect(hangingOf(addBoard(space(), 'c', game), NOW)[0]!.boards.map((board) => board.id)).toEqual(['g']);
});

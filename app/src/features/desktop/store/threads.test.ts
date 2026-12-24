import { chatReducer, INITIAL_CHAT_STATE } from '@/features/chat/chatReducer';

import { makeShow, startShow } from './layers';
import { freeBoard, newBoard, PLAY, START_FEN, type Board, type Thread, type Workspace } from './model';
import { move } from './moves';
import { positionBoard } from './play';
import { gameBoard, setBoard } from './subjects';
import {
  activeThread,
  addBoard,
  boardOnShow,
  changeBoard,
  changeThread,
  closeBoard,
  closeLibrary,
  closeThread,
  findSubject,
  isUntouched,
  lookAt,
  makeThread,
  newThread,
  newWorkspace,
  openLibrary,
  openSubject,
  openThread,
  putBoard,
  putBoardAfter,
  renameBoard,
  renameThread,
  reopenThread,
  showBoard,
  startThread,
  takeLook,
  threadOf,
  tintOf,
  touch,
} from './threads';

const NOW = 1_000_000;
const FRESH = { thread: 'fresh', board: 'fresh-b' };
const game = (id: string): Board => gameBoard(`b-${id}`, { id, time_class: 'rapid', outcome: 'lost', color: 'white', opponent: 'example_friend', ended_at: '2026-12-20T10:00:00Z' });
const ids = (space: Workspace) => space.threads.map((thread) => thread.id);
const begun = (space: Workspace, uci = 'e2e4') => changeBoard(space, boardOnShow(space).id, (board) => move(board, uci, NOW));

/** Three threads that were begun, the last of them on show. */
function three(): Workspace {
  let space = begun(newWorkspace('a', 'a-b', NOW));
  space = begun(newThread(space, { thread: 'b', board: 'b-b' }, NOW + 1), 'd2d4');
  return openSubject(space, 'c', [game('1')], NOW + 2);
}

test('a new visit is one thread, with every piece at home and nothing in it', () => {
  const space = newWorkspace('a', 'b', NOW);
  expect(ids(space)).toEqual(['a']);
  expect(boardOnShow(space).line).toEqual({ start: START_FEN, moves: [], cursor: 0 });
  expect(isUntouched(activeThread(space))).toBe(true);
});

describe('starting a thread', () => {
  test('gives each a colour of its own', () => {
    expect(new Set(three().threads.map((thread) => thread.color)).size).toBe(3);
  });

  test('goes to the one that is still untouched instead of making a second', () => {
    const space = newThread(three(), { thread: 'd', board: 'd-b' }, NOW + 3);
    const again = newThread(openThread(space, 'a'), { thread: 'e', board: 'e-b' }, NOW + 4);
    expect(ids(again)).toEqual(['a', 'b', 'c', 'd']);
    expect(again.active).toBe('d');
  });

  test('something that is opened takes the place of an untouched thread, with its colour', () => {
    const first = newWorkspace('a', 'a-b', NOW);
    const space = openSubject(first, 'x', [game('1')], NOW + 1);
    expect(ids(space)).toEqual(['a']);
    expect(activeThread(space)).toMatchObject({ color: activeThread(first).color, active: 'b-1' });
  });

  test('a thread with words, a name or half a question in it is never taken', () => {
    const base = newWorkspace('a', 'a-b', NOW);
    const changes: Partial<Thread>[] = [{ name: 'Mine' }, { draft: 'Why' }, { choices: { prompt: null, options: [] } }];
    for (const change of changes) {
      const space = { ...base, threads: base.threads.map((thread) => ({ ...thread, ...change })) };
      expect(ids(startThread(space, 'x', { boards: [freeBoard('x-b')], active: 'x-b' }, NOW))).toEqual(['a', 'x']);
    }
  });
});

test('a game that has a thread is gone to, not opened twice', () => {
  const space = openSubject(openThread(three(), 'a'), 'x', [gameBoard('other', { id: '1', time_class: 'rapid', outcome: 'lost', color: 'white' })], NOW + 5);
  expect(ids(space)).toEqual(['a', 'b', 'c']);
  expect(space.active).toBe('c');
  expect(findSubject(space, PLAY)).toBeNull();
});

test('only what happens in a thread moves it up, and looking at one takes its mark off', () => {
  const space = three();
  const unread = { ...space, threads: space.threads.map((thread) => (thread.id === 'a' ? { ...thread, unread: true } : thread)) };
  const opened = openThread(unread, 'a');
  expect(threadOf(opened, 'a')).toMatchObject({ unread: false, used: threadOf(space, 'a')!.used });
  expect(threadOf(touch(opened, 'a', NOW), 'a')!.used).toBeGreaterThan(threadOf(opened, 'c')!.used);
  expect(openThread(opened, 'a')).toBe(opened);
});

describe('deleting a thread', () => {
  test('goes to the one used last, and leaves the one on show alone when it is another', () => {
    const space = touch(openThread(three(), 'a'), 'a', NOW + 10);
    expect(closeThread(openThread(space, 'c'), 'c', FRESH, NOW).active).toBe('a');
    expect(closeThread(space, 'b', FRESH, NOW).active).toBe('a');
  });

  test('of the only one leaves a fresh one', () => {
    const space = closeThread(begun(newWorkspace('a', 'a-b', NOW)), 'a', FRESH, NOW + 1);
    expect(ids(space)).toEqual(['fresh']);
    expect(space.active).toBe('fresh');
  });

  test('can be undone, with everything that was in it', () => {
    const space = three();
    const back = reopenThread(closeThread(space, 'a', FRESH, NOW), 'a');
    expect(threadOf(back, 'a')).toEqual(threadOf(space, 'a'));
    expect(back.active).toBe('a');
    expect(back.closed).toEqual([]);
    expect(reopenThread(back, 'a')).toBe(back);
  });

  test('leaves behind what the coach was doing in it, and its words are read again', () => {
    const user = { kind: 'user', id: 'u', text: 'Why?', createdAt: '2026-12-24T00:00:00Z' } as const;
    const chat = chatReducer({ ...INITIAL_CHAT_STATE, sessionId: 's' }, { type: 'turn_started', user, assistantId: 'x', now: user.createdAt });
    const asked = changeThread(three(), 'a', (thread) => ({ ...thread, chat: chatReducer(chat, { type: 'stop_requested' }) }));
    const back = threadOf(reopenThread(closeThread(asked, 'a', FRESH, NOW), 'a'), 'a');
    expect(back).toMatchObject({ words: 'kept', cut: 'u', chat: { sessionId: 's', turn: { status: 'idle' }, items: [{ id: 'u', local: 0 }] } });
  });
});

test('a name the player gives stays, and an empty one goes back to its own', () => {
  const named = renameThread(three(), 'a', '  Sunday  ');
  expect(threadOf(named, 'a')!.name).toBe('Sunday');
  expect(threadOf(renameThread(named, 'a', ' '), 'a')!.name).toBeNull();
  expect(renameThread(named, 'a', 'Sunday')).toBe(named);
  expect(threadOf(renameThread(named, 'a', '\u202eMonday'), 'a')!.name).toBe('Monday');
  expect(threadOf(renameThread(named, 'a', '\u202e'), 'a')!.name).toBeNull();
});

test('a board that is left stops playing by itself, wherever the player goes', () => {
  const show = makeShow({ kind: 'line', title: 'x', start: START_FEN, steps: [{ uci: 'e2e4', san: 'e4', says: null, attacks: [], cp: null }] }, true);
  const showing = changeBoard(three(), 'b-1', (board) => startShow(board, show));
  const playing = (space: Workspace) => threadOf(space, 'c')!.boards[0]!.show!.playing;
  expect(playing(showing)).toBe(true);
  expect(playing(openThread(showing, 'a'))).toBe(false);
  expect(playing(openLibrary(showing, 'games'))).toBe(false);
  expect(playing(addBoard(showing, 'c', freeBoard('c2')))).toBe(false);
});

describe('several boards in one thread', () => {
  const two = () => addBoard(three(), 'c', positionBoard('c2', '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1'));

  test('a new one is beside the others and on show', () => {
    expect(activeThread(two()).boards.map((board) => board.id)).toEqual(['b-1', 'c2']);
    expect(boardOnShow(two()).id).toBe('c2');
    expect(boardOnShow(showBoard(two(), 'b-1')).id).toBe('b-1');
  });

  test('one that was never used gives its place up', () => {
    const space = addBoard(newWorkspace('a', 'a-b', NOW), 'a', game('1'));
    expect(activeThread(space).boards.map((board) => board.id)).toEqual(['b-1']);
  });

  test('the same set is there once', () => {
    // One that comes late does not take the place of what somebody has gone to meanwhile, not even of an empty board.
    const played = addBoard(three(), 'c', positionBoard('c2', '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1'));
    expect(boardOnShow(putBoardAfter(played, 'c', 'c2', game('1'))).id).toBe('b-1');
    const late = putBoardAfter(addBoard(played, 'c', freeBoard('c3')), 'c', 'c2', game('1'));
    expect(boardOnShow(late).id).toBe('c3');
    expect(threadOf(late, 'c')!.boards.map((board) => board.id)).toContain('b-1');
    const space = putBoard(putBoard(two(), 'c', setBoard('s', 'set')), 'c', setBoard('s2', 'set'));
    expect(activeThread(space).boards.map((board) => board.id)).toEqual(['b-1', 'c2', 's']);
  });

  test('closing one goes to the board beside it, and the last one stays', () => {
    const space = closeBoard(two(), 'c2');
    expect(boardOnShow(space).id).toBe('b-1');
    expect(closeBoard(space, 'b-1')).toBe(space);
  });

  test('can have names', () => {
    expect(boardOnShow(renameBoard(two(), 'c2', 'The idea')).name).toBe('The idea');
  });
});

describe('a page of the library', () => {
  const looking = () => lookAt(openLibrary(three(), 'games'), [game('2')]);

  test('shows what is pointed at without touching any thread', () => {
    expect(looking().threads).toEqual(openLibrary(three(), 'games').threads);
    expect(boardOnShow(looking()).id).toBe('b-2');
    expect(boardOnShow(closeLibrary(looking())).id).toBe('b-1');
  });

  test('wears the colour of the thread that has the game already, or the one it would get', () => {
    expect(tintOf(lookAt(looking(), [{ ...game('1'), id: 'again' }]))).toBe(threadOf(three(), 'c')!.color);
    expect(three().threads.map((thread) => thread.color)).not.toContain(tintOf(looking()));
  });

  test('gives way to a thread with its board as soon as something is done there', () => {
    const space = takeLook({ ...looking(), draft: 'Why?' }, 'd', NOW + 9);
    expect(space).toMatchObject({ library: null, look: null, active: 'd', draft: '' });
    expect(boardOnShow(space).subject).toMatchObject({ kind: 'game', id: '2' });
  });

  test('goes on in the thread that is about it, at the move the page was showing', () => {
    const line = { start: START_FEN, moves: ['e2e4', 'e7e5'].map((uci) => ({ uci, san: uci, by: 'me' as const, fen: START_FEN, note: null })), cursor: 2 };
    const home = changeBoard(three(), 'b-1', (board) => ({ ...board, line }));
    const seen = lookAt(openLibrary(openThread(home, 'a'), 'games'), [{ ...game('1'), id: 'seen', line: { ...line, cursor: 1 } }]);
    const space = takeLook(seen, 'd', NOW + 9);
    expect(space.active).toBe('c');
    expect(boardOnShow(space)).toMatchObject({ id: 'b-1', line: { cursor: 1 } });
    // Where the page asks for a better move, the thread waits for it as well.
    const asked = changeBoard(seen, 'seen', (board) => ({ ...board, retry: 2, from: 'progress' as const }));
    expect(boardOnShow(takeLook(asked, 'd', NOW + 9))).toMatchObject({ id: 'b-1', retry: 2, from: 'progress' });
  });

  test('stays open when a thread behind it is deleted', () => {
    expect(closeThread(openLibrary(three(), 'puzzles'), 'c', FRESH, NOW)).toMatchObject({ library: 'puzzles', active: 'b' });
  });
});

test('a thread is made with its first board on show', () => {
  const walk = newBoard('x', { kind: 'walk', id: 'w', title: 'Fork', walk: null, from: 0, going: false, trying: null, reply: null });
  expect(makeThread('t', 'teal', [walk])).toMatchObject({ active: 'x', words: 'here', used: 0 });
});

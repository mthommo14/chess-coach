import type { LessonLine } from '@/api/types';
import { chatReducer, INITIAL_CHAT_STATE } from '@/features/chat/chatReducer';

import { startDrill } from '../drill';
import { makeShow, startShow } from './layers';
import { lineFrom } from './line';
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
  hangThread,
  isUntouched,
  layBeside,
  lookAt,
  lookAway,
  makeThread,
  moveBoard,
  newThread,
  newWorkspace,
  openLibrary,
  openSubject,
  openThread,
  pairOf,
  putBack,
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
const game = (id: string): Board => gameBoard(`b-${id}`, { id, outcome: 'lost', color: 'white', opponent: 'example_friend', ended_at: '2026-12-20T10:00:00Z' });
const ids = (space: Workspace) => space.threads.map((thread) => thread.id);
const begun = (space: Workspace, uci = 'e2e4') => changeBoard(space, boardOnShow(space).id, (board) => move(board, uci, NOW));

/** Three threads that were begun, the last of them on show. */
function three(): Workspace {
  let space = begun(newWorkspace('a', 'a-b', NOW));
  space = begun(newThread(space, { thread: 'b', board: 'b-b' }, NOW + 1), 'd2d4');
  return openSubject(space, 'c', [game('1')], NOW + 2);
}

const ENDING = '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1';
/** The same with the boards b-1, c2 and c3 in the last of them, and c3 on show. */
const threeBoards = () => addBoard(addBoard(three(), 'c', positionBoard('c2', ENDING)), 'c', positionBoard('c3', ENDING));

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
  const space = openSubject(openThread(three(), 'a'), 'x', [gameBoard('other', { id: '1', outcome: 'lost', color: 'white' })], NOW + 5);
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

  test('is undone from another thread without going there', () => {
    const space = openThread(three(), 'b');
    const back = reopenThread(closeThread(space, 'a', FRESH, NOW), 'a', false);
    expect(back.active).toBe('b');
    expect(threadOf(back, 'a')).toEqual(threadOf(space, 'a'));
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
    const before = boardOnShow(played);
    expect(boardOnShow(putBoardAfter(played, 'c', before, game('1'))).id).toBe('b-1');
    const late = putBoardAfter(addBoard(played, 'c', freeBoard('c3')), 'c', before, game('1'));
    expect(boardOnShow(late).id).toBe('c3');
    expect(threadOf(late, 'c')!.boards.map((board) => board.id)).toContain('b-1');
    const space = putBoard(putBoard(two(), 'c', setBoard('s', 'set')), 'c', setBoard('s2', 'set'));
    expect(activeThread(space).boards.map((board) => board.id)).toEqual(['b-1', 'c2', 's']);
  });

  test('one that comes late hangs beside what somebody has gone to, and a lesson that plays there plays on', () => {
    const lesson = newBoard('w', { kind: 'walk', id: 'walk-1', title: 'The Italian Game', walk: null, from: 0, going: true, trying: null, reply: null });
    const playing = addBoard(two(), 'c', lesson);
    const late = putBoardAfter(playing, 'c', boardOnShow(two()), setBoard('s', 'set'));
    expect(activeThread(late).boards.map((board) => board.id)).toEqual(['b-1', 'c2', 'w', 's']);
    expect(boardOnShow(late)).toMatchObject({ id: 'w', subject: { going: true } });
    const again = putBoardAfter(late, 'c', boardOnShow(two()), setBoard('s2', 'set'));
    expect(activeThread(again)).toEqual(activeThread(late));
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

describe('two boards beside each other', () => {
  const pair = (space: Workspace) => pairOf(activeThread(space));

  test('the one that is laid down is the one that is meant, on the side it was laid', () => {
    const boards = threeBoards();
    expect(pair(boards)).toBeNull();
    const right = layBeside(boards, 'b-1', 'r');
    expect(pair(right)).toEqual(['c3', 'b-1']);
    expect(boardOnShow(right).id).toBe('b-1');
    expect(pair(layBeside(boards, 'b-1', 'l'))).toEqual(['b-1', 'c3']);
    // The board on show is not laid beside itself.
    expect(layBeside(boards, 'c3', 'r')).toBe(boards);
  });

  test('what plays on the first is over when the second is laid, and something that stands still is left alone', () => {
    const steps = ['e2e4', 'e7e5'].map((uci) => ({ uci, san: uci, says: '', attacks: [], cp: null }));
    const shows = (playing: boolean) => changeBoard(threeBoards(), 'c3', (board) => startShow(board, makeShow({ kind: 'line', title: '', ask: null, start: START_FEN, steps }, playing)));
    const first = (space: Workspace) => activeThread(layBeside(space, 'b-1', 'r')).boards.find(({ id }) => id === 'c3')!;
    expect(first(shows(true)).show?.playing ?? false).toBe(false);
    expect(first(shows(false)).show).toEqual(boardOnShow(shows(false)).show);
  });

  test('they lie as they hang at the edge, whoever says so', () => {
    const boards = threeBoards();
    const order = (space: Workspace) => activeThread(space).boards.map((board) => board.id);
    // Laid down without a side it goes where it hangs.
    const laid = layBeside(boards, 'b-1');
    expect([order(laid), pair(laid)]).toEqual([['b-1', 'c2', 'c3'], ['b-1', 'c3']]);
    // A hand that lays it on the other side hangs it there.
    const right = layBeside(boards, 'b-1', 'r');
    expect([order(right), pair(right)]).toEqual([['c2', 'c3', 'b-1'], ['c3', 'b-1']]);
    const left = layBeside(showBoard(boards, 'b-1'), 'c3', 'l');
    expect([order(left), pair(left)]).toEqual([['c3', 'b-1', 'c2'], ['c3', 'b-1']]);
    // And hanging one before the other lays them the other way round.
    expect(pair(moveBoard(right, 'b-1', 0))).toEqual(['b-1', 'c3']);
  });

  test('touching the other one moves nothing, and a third takes the place of the one on its side', () => {
    const touched = showBoard(layBeside(threeBoards(), 'b-1', 'r'), 'c3');
    expect(pair(touched)).toEqual(['c3', 'b-1']);
    expect(pair(layBeside(touched, 'c2', 'r'))).toEqual(['c3', 'c2']);
    expect(pair(layBeside(touched, 'c2', 'l'))).toEqual(['c2', 'b-1']);
  });

  test('another board lies there alone, and coming back to either brings both', () => {
    const away = showBoard(layBeside(threeBoards(), 'b-1', 'r'), 'c2');
    expect(pair(away)).toBeNull();
    expect(pair(showBoard(away, 'c3'))).toEqual(['c3', 'b-1']);
  });

  test('putting one back or closing it leaves the other on show, whichever was touched last', () => {
    const boards = threeBoards();
    const two = layBeside(boards, 'b-1', 'r');
    for (const space of [putBack(two, 'b-1'), putBack(showBoard(two, 'c3'), 'b-1'), closeBoard(two, 'b-1')]) {
      expect(pair(space)).toBeNull();
      expect(boardOnShow(space).id).toBe('c3');
    }
    expect(putBack(boards, 'c3')).toBe(boards);
  });

  test('something new comes in the place of a board that was never used', () => {
    const two = layBeside(addBoard(threeBoards(), 'c', freeBoard('c4')), 'b-1', 'r');
    expect(pair(addBoard(showBoard(two, 'c4'), 'c', game('2')))).toEqual(['b-2', 'b-1']);
  });
});

describe('the order along the edge', () => {
  test('a board hangs where a hand has put it, and stays on show', () => {
    const space = threeBoards();
    const order = (now: Workspace) => activeThread(now).boards.map((board) => board.id);
    expect(order(moveBoard(space, 'c3', 0))).toEqual(['c3', 'b-1', 'c2']);
    expect(order(moveBoard(space, 'b-1', 2))).toEqual(['c2', 'c3', 'b-1']);
    expect(boardOnShow(moveBoard(space, 'c3', 0)).id).toBe('c3');
    expect(moveBoard(space, 'c2', 1)).toBe(space);
  });

  test('a thread hangs where a hand has put it until something happens in it', () => {
    const order = (space: Workspace) => [...space.threads].sort((a, b) => (b.hangs ?? b.used) - (a.hangs ?? a.used)).map((thread) => thread.id);
    const space = three();
    const [a, b, c] = ['a', 'b', 'c'].map((id) => threadOf(space, id)!.used) as [number, number, number];
    expect(order(space)).toEqual(['c', 'b', 'a']);
    const moved = hangThread(space, 'a', c, b);
    expect(order(moved)).toEqual(['c', 'a', 'b']);
    expect(order(hangThread(space, 'a', null, c))).toEqual(['a', 'c', 'b']);
    expect(order(hangThread(space, 'c', a, null))).toEqual(['b', 'a', 'c']);
    // Where it was used last is not forgotten: that is where the player goes when a thread is deleted.
    expect(threadOf(moved, 'a')!.used).toBe(a);
    expect(order(touch(moved, 'b', NOW + 9))).toEqual(['b', 'c', 'a']);
    expect(threadOf(touch(moved, 'a', NOW + 9), 'a')!.hangs).toBeNull();
  });
});

describe('a page of the library', () => {
  const looking = () => lookAt(openLibrary(three(), 'games'), [game('2')]);

  test('shows what is pointed at without touching any thread', () => {
    expect(looking().threads).toEqual(openLibrary(three(), 'games').threads);
    expect(boardOnShow(looking()).id).toBe('b-2');
    expect(boardOnShow(closeLibrary(looking())).id).toBe('b-1');
  });

  test('keeps its board on the way to another place or another page until something else is shown, or there is nothing to show', () => {
    expect(boardOnShow(openLibrary(looking(), 'games', 'one')).id).toBe('b-2');
    const other = openLibrary(looking(), 'puzzles');
    expect(boardOnShow(other).id).toBe('b-2');
    expect(boardOnShow(lookAt(other, [game('3')])).id).toBe('b-3');
    expect(boardOnShow(lookAway(other)).id).toBe('b-1');
    // Its own stays, whatever part of it is open.
    expect(boardOnShow(lookAway(openLibrary(looking(), 'games', 'one'))).id).toBe('b-2');
    // And from the table there is that of the thread.
    expect(boardOnShow(openLibrary(closeLibrary(other), 'games')).id).toBe('b-1');
  });

  test('wears one colour whatever is pointed at, and it is that of the thread which begins there', () => {
    const color = tintOf(looking());
    expect(tintOf(lookAt(looking(), [{ ...game('1'), id: 'again' }]))).toBe(color);
    expect(three().threads.map((thread) => thread.color)).not.toContain(color);
    expect(activeThread(takeLook(looking(), 'd', NOW + 9)).color).toBe(color);
    // A thread that nothing has happened in gives its place, and its colour with it.
    const waits = newThread(three(), { thread: 'd', board: 'b-d' }, NOW + 9);
    const there = lookAt(openLibrary(openThread(waits, 'c'), 'games'), [game('2')]);
    expect(tintOf(there)).toBe(threadOf(waits, 'd')!.color);
    expect(activeThread(takeLook(there, 'e', NOW + 10)).color).toBe(tintOf(there));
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

  describe('gives way to a thread that stands somewhere else in the same thing:', () => {
    const line = (...ucis: string[]) => ({ ...lineFrom(START_FEN, ucis.map((uci) => ({ uci })), 'lesson'), cursor: ucis.length });
    const lesson = (id: string, branch: string, ...ucis: string[]): Board => newBoard(id, { kind: 'lesson', id: 'l', name: null, count: 2, done: 0, branch, drill: null }, { line: line(...ucis) });
    /** The page shows `seen` while a thread has `had` of it, and another thread is on show behind the page. */
    const given = (had: readonly Board[], seen: Board) => {
      const home = openThread(startThread(three(), 'd', { boards: had, active: had[0]!.id }, NOW + 5), 'a');
      return boardOnShow(takeLook(lookAt(openLibrary(home, 'lessons'), [seen]), 'e', NOW + 9));
    };
    const ucis = (board: Board) => board.line.moves.map(({ uci }) => uci);

    test('the line of a lesson that the page shows is the one that goes on', () => {
      const there = given([lesson('mine', 'one', 'e2e4', 'e7e5')], lesson('seen', 'two', 'e2e4', 'c7c5'));
      expect(there).toMatchObject({ id: 'mine', subject: { branch: 'two' }, line: { cursor: 2 } });
      expect(ucis(there)).toEqual(['e2e4', 'c7c5']);
    });

    test('a line that is being played from memory is not given up for it', () => {
      const mine = lesson('mine', 'one', 'e2e4');
      const drill = { ...mine, subject: { ...mine.subject, drill: startDrill({ id: 'one' } as LessonLine) } as Board['subject'] };
      expect(given([drill], lesson('seen', 'two', 'e2e4', 'c7c5'))).toEqual(drill);
    });

    test('a game between two AIs has the moves that the page has, and never fewer', () => {
      const ai = (id: string, ...moves: string[]) => newBoard(id, { kind: 'ai', id: 'g', title: '', status: 'playing', mine: null }, { line: line(...moves) });
      expect(ucis(given([ai('mine', 'e2e4')], ai('seen', 'e2e4', 'e7e5')))).toEqual(['e2e4', 'e7e5']);
      expect(ucis(given([ai('mine', 'e2e4', 'e7e5')], ai('seen', 'e2e4')))).toEqual(['e2e4', 'e7e5']);
    });

    test('of a note with several boards it is the one that the page shows', () => {
      const note = (id: string, at: number, ...moves: string[]) => newBoard(id, { kind: 'note', id: 'n', title: 'Forks', at, answer: null, question: null, tries: 0, verdict: null, text: null, after: [] } as unknown as Board['subject'], { line: line(...moves) });
      expect(given([note('n1', 0, 'e2e4'), note('n2', 1, 'd2d4')], note('seen', 1, 'd2d4')).id).toBe('n2');
    });
  });

  test('stays open when a thread behind it is deleted', () => {
    expect(closeThread(openLibrary(three(), 'puzzles'), 'c', FRESH, NOW)).toMatchObject({ library: 'puzzles', active: 'b' });
  });
});

test('a thread is made with its first board on show', () => {
  const walk = newBoard('x', { kind: 'walk', id: 'w', title: 'Fork', walk: null, from: 0, going: false, trying: null, reply: null });
  expect(makeThread('t', 'teal', [walk])).toMatchObject({ active: 'x', words: 'here', used: 0 });
});

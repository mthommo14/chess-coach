/** The store as the page uses it: what it keeps, what another window sees of it, and what a full browser does to it. */
import type { Puzzle, PuzzleSet } from '@/api/types';
import { mergeProgress, progressKey, readProgress } from '@/features/puzzle/setProgress';

import type * as ToastModule from '../toast';
import { FakeBrowser, type FakeWindow } from '../../../../dev/fake-browser';
import version1 from '../../../../dev/fixtures/browser-version-1.json';
import fixtures from '../../../../dev/fixtures/puzzles.json';

import { makeShow } from './layers';
import type { Board, Thread } from './model';
import type * as MovesModule from './moves';
import type * as PlayModule from './play';
import type * as SubjectsModule from './subjects';
import type * as ThreadsModule from './threads';
import type * as WorkspaceModule from './workspace';

const load = () => ({
  ...jest.requireActual<typeof WorkspaceModule>('./workspace'),
  threads: jest.requireActual<typeof ThreadsModule>('./threads'),
  move: jest.requireActual<typeof MovesModule>('./moves').move,
  ...jest.requireActual<typeof PlayModule>('./play'),
  sets: jest.requireActual<typeof SubjectsModule>('./subjects'),
  toast: jest.requireActual<typeof ToastModule>('../toast').toastNow,
});
type Page = FakeWindow<ReturnType<typeof load>>;

let browser: FakeBrowser;
beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse('2026-12-24T00:00:00Z') });
  browser = new FakeBrowser();
});
afterEach(() => {
  browser.end();
  jest.useRealTimers();
});

const settle = () => jest.advanceTimersByTime(1000);
/** The player moves both sides, so that nothing waits for Stockfish. */
const plays = (page: Page, uci: string) => page.run(({ workspace, move }) => workspace.change((board) => move({ ...board, opponent: null }, uci, Date.now())));
const starts = (page: Page) =>
  page.run(({ workspace, threads, newId }) => workspace.update((space) => threads.newThread(space, { thread: `t-${newId()}`, board: newId() }, Date.now())));
const goes = (page: Page, id: string) => page.run(({ workspace, threads }) => workspace.update((space) => threads.openThread(space, id)));
const deletes = (page: Page, at: number) =>
  page.run(({ workspace, threads, newId }) => workspace.update((space) => threads.closeThread(space, space.threads[at]!.id, { thread: 'fresh', board: newId() }, Date.now())));
const says = (page: Page, how: (thread: Thread) => Thread) => page.run(({ workspace }) => workspace.changeThread(how));

const sans = (thread: Thread) => thread.boards[0]!.line.moves.map((one) => one.san);
const all = (page: Page) => page.run(({ workspace }) => workspace.get().threads);
const lines = (page: Page) => all(page).map(sans);
const active = (page: Page) => page.run(({ workspace }) => workspace.active());
const told = (page: Page) => page.run(({ toast }) => toast()?.text ?? null);
const keys = (start: string) => [...browser.kept.keys()].filter((key) => key.startsWith(start));

/** A thread with a question that the server has, and what there is of its answer. */
const talked = (thread: Thread, answer: string): Thread => ({
  ...thread,
  asked: 'Why?',
  chat: {
    ...thread.chat,
    sessionId: `s-${thread.id}`,
    items: [
      { kind: 'user', id: 'u', text: 'Why?', createdAt: '2026-12-24T00:00:00Z' },
      { kind: 'assistant', id: 'a', parts: [{ kind: 'text', id: 'p', text: answer }], createdAt: '2026-12-24T00:00:00Z', status: 'done' },
    ],
  },
});

describe('after a reload', () => {
  test('the threads are there, with the one used last and what was typed in it', () => {
    const page = browser.open(load);
    plays(page, 'e2e4');
    starts(page);
    plays(page, 'd2d4');
    says(page, (thread) => ({ ...thread, draft: 'a half-written question' }));
    // It goes before the timer has saved anything.
    page.close();
    const again = browser.open(load);
    expect(lines(again)).toEqual([['e4'], ['d4']]);
    expect(active(again).draft).toBe('a half-written question');
  });

  test('a deleted thread is gone from the browser too', () => {
    const page = browser.open(load);
    plays(page, 'e2e4');
    starts(page);
    plays(page, 'd2d4');
    settle();
    expect(keys('chess-coach.thread.v2')).toHaveLength(2);
    deletes(page, 0);
    settle();
    expect(keys('chess-coach.thread.v2')).toHaveLength(1);
    expect(lines(browser.open(load))).toEqual([['d4']]);
  });

  test('what cannot be read starts afresh', () => {
    browser.kept.set('chess-coach.threads.v2', '{"version":2,"order":["a"]');
    expect(lines(browser.open(load))).toEqual([[]]);
  });

  test('a board that was kept with the line shown on it last is there, and that line is kept no longer', () => {
    const page = browser.open(load);
    plays(page, 'e2e4');
    starts(page);
    plays(page, 'd2d4');
    settle();
    page.close();
    // As the build before wrote each board: with `last`, on the first one after the line had left the board.
    keys('chess-coach.thread.v2').forEach((key, at) => {
      const kept = JSON.parse(browser.kept.get(key)!) as { readonly boards: readonly { readonly line: { readonly moves: readonly { readonly fen: string }[] } }[] };
      const last = makeShow({ kind: 'line', title: 'The answer', start: kept.boards[0]!.line.moves[0]!.fen, steps: [{ uci: 'g8f6', san: 'Nf6', says: null, attacks: [], cp: null }] }, false);
      browser.kept.set(key, JSON.stringify({ ...kept, boards: kept.boards.map((board) => ({ ...board, show: at === 0 ? null : { ...last, at: 1 }, last })) }));
    });
    const again = browser.open(load);
    expect(lines(again)).toEqual([['e4'], ['d4']]);
    const boards = all(again).map((thread) => thread.boards[0]!);
    expect(boards.map((board) => board.show && [board.show.title, board.show.at])).toEqual([null, ['The answer', 1]]);
    for (const board of boards) expect(board).not.toHaveProperty('last');
    says(again, (thread) => ({ ...thread, draft: 'x' }));
    settle();
    expect(browser.kept.get(`chess-coach.thread.v2:${active(again).id}`)).not.toContain('"last"');
  });

  test('somebody else has threads of their own, under their name', () => {
    const page = browser.open(load);
    plays(page, 'e2e4');
    page.close();
    browser.kept.set('chess-coach.player.v1', 'friend');
    const friend = browser.open(load);
    expect(lines(friend)).toEqual([[]]);
    plays(friend, 'd2d4');
    friend.close();
    expect(keys('chess-coach.threads')).toEqual(['chess-coach.threads.v2', 'chess-coach.threads.v2@friend']);
    browser.kept.delete('chess-coach.player.v1');
    expect(lines(browser.open(load))).toEqual([['e4']]);
  });
});

describe('two windows on the same threads', () => {
  /** Each with a thread of its own on show. */
  function two(): readonly [Page, Page] {
    const first = browser.open(load);
    plays(first, 'e2e4');
    settle();
    const second = browser.open(load);
    starts(second);
    plays(second, 'd2d4');
    settle();
    return [first, second];
  }

  test('keep the thread that each has on show, and both have both', () => {
    const [first, second] = two();
    expect([lines(first), lines(second)]).toEqual([[['e4'], ['d4']], [['e4'], ['d4']]]);
    expect([sans(active(first)), sans(active(second))]).toEqual([['e4'], ['d4']]);
  });

  test('do not lose a move of the other when both play at the same time', () => {
    const [first, second] = two();
    plays(first, 'e7e5');
    plays(second, 'd7d5');
    settle();
    const both = [['e4', 'e5'], ['d4', 'd5']];
    expect([lines(first), lines(second), lines(browser.open(load))]).toEqual([both, both, both]);
  });

  test('a thread that one deletes goes from the other, unless it is on show there', () => {
    const [first, second] = two();
    starts(first);
    plays(first, 'c2c4');
    settle();
    deletes(second, 0);
    settle();
    expect(lines(first)).toEqual([['d4'], ['c4']]);
    deletes(first, 0);
    settle();
    expect(sans(active(second))).toEqual(['d4']);
  });

  test('a deleted thread that the other goes on with is there again, and only once, also with Undo', () => {
    const [first, second] = two();
    const { id } = active(first);
    goes(second, id);
    deletes(first, 0);
    settle();
    plays(second, 'e7e5');
    settle();
    expect(lines(first)).toEqual([['d4'], ['e4', 'e5']]);
    first.run(({ workspace, threads }) => workspace.update((space) => threads.reopenThread(space, id)));
    settle();
    for (const page of [first, second, browser.open(load)]) expect(lines(page).toSorted()).toEqual([['d4'], ['e4', 'e5']]);
  });

  test('an answer that is read in one goes on there while the other turns the board', () => {
    const [first, second] = two();
    goes(second, active(first).id);
    says(first, (thread) => {
      const { chat } = talked(thread, 'It takes');
      return { ...thread, asked: 'Why?', chat: { ...chat, turn: { status: 'running', startedAt: '2026-12-24T00:00:00Z', assistantId: 'a' } } };
    });
    settle();
    expect(active(second)).toMatchObject({ cut: 'u', words: 'kept' });
    second.run(({ workspace }) => workspace.change((board) => ({ ...board, orientation: 'black' })));
    settle();
    expect(active(first)).toMatchObject({
      words: 'here',
      chat: { turn: { status: 'running' }, items: [{ id: 'u' }, { id: 'a' }] },
      boards: [{ orientation: 'black' }],
    });
  });

  test('the words that both have read stay when only the board changes', () => {
    const [first, second] = two();
    goes(second, active(first).id);
    for (const page of [first, second]) {
      says(page, (thread) => talked(thread, 'It takes the centre.'));
      settle();
    }
    says(first, (thread) => ({ ...thread, words: 'here' }));
    plays(second, 'e7e5');
    settle();
    expect(sans(active(first))).toEqual(['e4', 'e5']);
    expect(active(first)).toMatchObject({ words: 'here', chat: { items: [{ id: 'u' }, { id: 'a' }] } });
  });

  /** The first window reads an answer: what there is of it, and whether more comes. */
  const reads = (page: Page, answer: string, more: boolean) =>
    says(page, (thread) => {
      const { chat } = talked(thread, answer);
      const turn = more ? ({ status: 'running', startedAt: '2026-12-24T00:00:00Z', assistantId: 'a' } as const) : ({ status: 'idle', startedAt: null, assistantId: null } as const);
      return { ...thread, asked: 'Why?', chat: { ...chat, turn } };
    });

  test('a move in one stays when the other reads an answer all the while and ends it with a board more', () => {
    const [first, second] = two();
    goes(second, active(first).id);
    reads(first, 'It', true);
    settle();
    // Nothing settles from here on: a word comes every tenth of a second, and the move is saved between two of them.
    const words = 'It takes the centre and opens a line'.split(' ');
    words.forEach((_, at) => {
      if (at === 2) plays(second, 'e7e5');
      reads(first, words.slice(0, at + 1).join(' '), true);
      jest.advanceTimersByTime(100);
    });
    expect(sans(active(first))).toEqual(['e4', 'e5']);
    // The answer ends, and the coach has put a board of its own beside the game.
    says(first, (thread) => ({ ...thread, boards: [...thread.boards, { ...thread.boards[0]!, id: 'shown', name: 'From the coach' }] }));
    reads(first, 'It takes the centre and opens a line.', false);
    settle();
    for (const page of [first, second, browser.open(load)]) {
      expect(active(page).boards.map((board) => [board.name, board.line.moves.map((one) => one.san)])).toEqual([[null, ['e4', 'e5']], ['From the coach', ['e4', 'e5']]]);
    }
    expect(active(first)).toMatchObject({ words: 'here', chat: { turn: { status: 'idle' }, items: [{ id: 'u' }, { id: 'a' }] } });
  });

  test('a question that waits for the end of an answer in one still waits there when the other saves the thread', () => {
    const [first, second] = two();
    goes(second, active(first).id);
    reads(first, 'It takes', true);
    says(first, (thread) => ({ ...thread, draft: 'And then?', later: true }));
    settle();
    plays(second, 'e7e5');
    settle();
    expect(sans(active(first))).toEqual(['e4', 'e5']);
    expect(active(first)).toMatchObject({ draft: 'And then?', later: true, chat: { turn: { status: 'running' } } });
  });

  test('what is said in one stays there when the other saves a move a moment later, and both have it', () => {
    const [first, second] = two();
    goes(second, active(first).id);
    const remark = (id: string, at: number) => ({ kind: 'notice', id, text: id, createdAt: new Date(Date.now() + at).toISOString(), local: 0 }) as const;
    says(first, (thread) => ({ ...thread, asked: 'Why?', chat: { ...thread.chat, items: [remark('before', 0)] } }));
    settle();
    plays(second, 'e7e5');
    jest.advanceTimersByTime(100);
    says(first, (thread) => ({ ...thread, chat: { ...thread.chat, items: [...thread.chat.items, remark('a moment later', 1)] } }));
    settle();
    for (const page of [first, second, browser.open(load)]) {
      expect(sans(active(page))).toEqual(['e4', 'e5']);
      expect(active(page).chat.items.map((item) => item.id)).toEqual(['before', 'a moment later']);
    }
  });

  test('what each has changed since it last saved is kept, board by board, and what both changed is as in the one that saves last', () => {
    const [first, second] = two();
    goes(second, active(first).id);
    says(first, (thread) => ({ ...thread, boards: [...thread.boards, { ...thread.boards[0]!, id: 'second', name: 'Another' }] }));
    settle();
    const named = (page: Page, id: string, name: string) => says(page, (thread) => ({ ...thread, boards: thread.boards.map((board) => (board.id === id ? { ...board, name } : board)) }));
    // Each changes a board of its own, and both the same draft, a moment apart.
    plays(first, 'e7e5');
    says(first, (thread) => ({ ...thread, draft: 'from the first' }));
    jest.advanceTimersByTime(100);
    named(second, 'second', 'The ending');
    says(second, (thread) => ({ ...thread, draft: 'from the second' }));
    settle();
    for (const page of [first, second, browser.open(load)]) {
      expect(active(page).boards.map((board) => [board.name, board.line.moves.map((one) => one.san)])).toEqual([[null, ['e4', 'e5']], ['The ending', ['e4']]]);
      expect(active(page).draft).toBe('from the second');
    }
  });
});

test('two windows on one thread have its boards in the order that one has hung them in, when the other has changed one of them meanwhile', () => {
  const first = browser.open(load);
  plays(first, 'e2e4');
  says(first, (thread) => ({ ...thread, boards: [...thread.boards, { ...thread.boards[0]!, id: 'second', name: 'Another' }] }));
  settle();
  const second = browser.open(load);
  // The one that hangs them saves last, and has not heard of the move by then.
  plays(second, 'e7e5');
  jest.advanceTimersByTime(100);
  first.run(({ workspace, threads }) => workspace.update((space) => threads.moveBoard(space, 'second', 0)));
  settle();
  for (const page of [first, second, browser.open(load)]) {
    expect(active(page).boards.map((board) => [board.name, board.line.moves.map((one) => one.san)])).toEqual([['Another', ['e4']], [null, ['e4', 'e5']]]);
  }
});

describe('a set of puzzles that is open in two windows', () => {
  const [FORK, QUEEN, ROOK] = ['mine:143211223344:21:missed_chance', 'mine:151177889900:7:refute_mine', 'lichess:01K7p'].map((id) => (fixtures as unknown as Puzzle[]).find((one) => one.id === id)!) as [Puzzle, Puzzle, Puzzle];
  const setOf = (puzzles: readonly Puzzle[], endless = false) => ({ id: 's1', title: 'Forks', count: puzzles.length, attempted: 0, endless, puzzles }) as unknown as PuzzleSet;
  const KEY = progressKey('s1');

  const session = (page: Page) => page.run(({ workspace, sets }) => sets.sessionOf(workspace.onShow()));
  /** The number of the puzzle, how far it is, the moves on the board, and how many results there are. */
  const stand = (page: Page) => {
    const { index, puzzle, progress } = session(page)!;
    return [index, puzzle?.phase ?? null, sans(active(page)).join(' '), Object.keys(progress.results).length];
  };
  /** The results as the browser has them. The page keeps them at once. */
  const known = () => readProgress(JSON.parse(browser.kept.get(KEY) ?? 'null'));
  const keeps = (page: Page) => void (session(page) && browser.kept.set(KEY, JSON.stringify(mergeProgress(known(), session(page)!.progress))));
  type Rule = (sets: typeof SubjectsModule, board: Board) => Board;
  function acts(page: Page, how: Rule) {
    page.run(({ workspace, sets }) => workspace.change((board) => how(sets, board)));
    keeps(page);
  }
  /** The page loads a set that is not there. */
  const works = (page: Page, set: PuzzleSet) => acts(page, (sets, board) => (sets.setOf(board)?.session === null ? sets.setLoaded(board, set, known(), Date.now()) : board));
  /** The player's move. */
  const tries = (page: Page, uci: string) => page.run(({ move }) => acts(page, (_, board) => move(board, uci, Date.now())));
  const next: Rule = (sets, board) => sets.actOnPuzzle(board, { type: 'auto_move_played', now: Date.now() });
  const ready: Rule = (sets, board) => sets.actOnPuzzle(board, { type: 'lead_in_played', now: Date.now() });
  const goes = (index: number): Rule => (sets, board) => sets.openPuzzle(board, index, Date.now());

  /** Both show the first puzzle, which waits for a move. */
  function two(set: PuzzleSet): readonly [Page, Page] {
    const first = browser.open(load);
    acts(first, (sets, { id }) => sets.setBoard(id, 's1'));
    works(first, set);
    acts(first, ready);
    settle();
    const second = browser.open(load);
    works(second, set);
    return [first, second];
  }
  /** What is saved from now on, once both have done what they do by themselves. */
  function saves([first, second]: readonly [Page, Page], set: PuzzleSet): number {
    const texts = Array.from({ length: 5 }, () => {
      settle();
      for (const page of [first, second]) {
        works(page, set);
        if (session(page)?.puzzle?.phase === 'intro') acts(page, ready);
      }
      return keys('chess-coach.thread').map((key) => browser.kept.get(key)).join();
    });
    return new Set(texts.slice(1)).size - 1;
  }

  test('a puzzle that nobody touches stands still in both', () => {
    const set = setOf([FORK, QUEEN]);
    const pages = two(set);
    const before = session(pages[0]);
    expect(saves(pages, set)).toBe(0);
    expect(session(pages[0])).toBe(before);
    expect(pages.map(stand)).toEqual([[0, 'solving', 'Qc8', 0], [0, 'solving', 'Qc8', 0]]);
  });

  test('what is done in one is there in the other as it stands, and the results of both count', () => {
    const set = setOf([FORK, QUEEN, ROOK]);
    const pages = two(set);
    const [first, second] = pages;
    const both = (...as: unknown[]) => {
      expect(saves(pages, set)).toBe(0);
      expect(pages.map(stand)).toEqual([as, as]);
    };
    tries(first, 'd5e7');
    acts(first, next);
    both(0, 'solving', 'Qc8 Ne7+ Kh8', 0);
    tries(second, 'e7c8');
    both(0, 'solved', 'Qc8 Ne7+ Kh8 Nxc8', 1);
    acts(first, goes(1));
    both(1, 'solving', 'Nxe5', 1);
    tries(first, 'd8g5');
    both(1, 'solved', 'Nxe5 Qg5', 2);
    acts(second, goes(2));
    acts(second, ready);
    acts(second, (sets, board) => sets.actOnPuzzle(board, { type: 'clue' }));
    both(2, 'solving', 'Rb8', 2);
    expect(session(first)!.puzzle).toMatchObject({ hints: 1 });
    // From the beginning again, where the results of the round before count no more.
    acts(first, (sets, board) => sets.playSetAgain(board, Date.now()));
    both(0, 'solving', 'Qc8', 0);
  });

  test('an answer that plays to its end in both is one result, and is sent under one name', () => {
    const set = setOf([QUEEN, ROOK]);
    const pages = two(set);
    acts(pages[0], (sets, board) => sets.actOnPuzzle(board, { type: 'reveal', now: Date.now() }));
    settle();
    for (const page of pages) acts(page, next);
    const [one, other] = pages.map((page) => session(page)!.pendingAttempt);
    expect(one).toMatchObject({ result: 'failed', id: expect.any(String) });
    expect(other!.id).toBe(one!.id);
  });

  test('a practice without an end goes on in both to a puzzle that only one has got', () => {
    const [one, more] = [setOf([QUEEN], true), setOf([QUEEN, ROOK], true)];
    const pages = two(one);
    const [first, second] = pages;
    tries(first, 'd8g5');
    acts(first, (sets, board) => sets.openPuzzle(sets.morePuzzles(board, [ROOK], 1, Date.now()), 1, Date.now()));
    settle();
    // The set that the second has read ends before that puzzle, so it waits for it as for any next one.
    works(second, one);
    expect(second.run(({ workspace, sets }) => sets.wantsMore(workspace.onShow()))).toEqual({ set: 's1', have: 1 });
    acts(second, (sets, board) => sets.morePuzzles(board, [ROOK], 1, Date.now()));
    expect(saves(pages, more)).toBe(0);
    expect(pages.map(stand)).toEqual([[1, 'solving', 'Rb8', 1], [1, 'solving', 'Rb8', 1]]);
  });

  test('a game that goes on from a puzzle stands still in both too, over the set as it is', () => {
    const set = setOf([QUEEN, ROOK]);
    const pages = two(set);
    const [first, second] = pages;
    tries(first, 'd8g5');
    acts(first, (sets, board) => sets.playOn(board, 'g-1'));
    expect(saves(pages, set)).toBe(0);
    // Stockfish answers in one of them.
    second.run(({ workspace, engineMove, playFen }) => workspace.change((board) => engineMove(board, playFen(board), 'd2d3', 3)));
    expect(saves(pages, set)).toBe(0);
    for (const page of pages) expect(stand(page)).toEqual([0, 'solved', 'd3', 1]);
    acts(second, goes(1));
    expect(saves(pages, set)).toBe(0);
    for (const page of pages) expect(stand(page)).toEqual([1, 'solving', 'Rb8', 1]);
  });
});

describe('a browser that is full', () => {
  const size = () => [...browser.kept].reduce((sum, [key, value]) => sum + key.length + value.length, 0);

  /** Three threads with something said in each. */
  function talks(): Page {
    const page = browser.open(load);
    const remark = (at: number) => ({ kind: 'notice', id: `n${at}`, text: 'x'.repeat(300), createdAt: '2026-12-24T00:00:00Z', local: 0 }) as const;
    for (const uci of ['e2e4', 'd2d4', 'c2c4']) {
      starts(page);
      plays(page, uci);
      says(page, (thread) => ({ ...thread, chat: { ...thread.chat, sessionId: `s-${uci}`, items: [remark(1), remark(2)] } }));
      settle();
    }
    return page;
  }

  test('does not let go of words that the server does not have', () => {
    const page = talks();
    browser.room = size();
    plays(page, 'e7e5');
    settle();
    expect(told(page)).toMatch(/no room left/);
    expect(all(browser.open(load)).map((thread) => thread.chat.items.length)).toEqual([2, 2, 2]);
  });

  test('lets go first of what is only there to begin sooner', () => {
    const page = talks();
    const spare = ['chess-coach.answer:games', 'chess-coach.answer:path@p2', 'chess-coach.first-screen.v1', 'chess-coach.pieces.v1', 'chess-coach.found.v1'];
    for (const key of spare) browser.kept.set(key, 'x'.repeat(20));
    browser.kept.set('chess-coach.desktop-appearance.v1', '{}');
    browser.room = size();
    plays(page, 'e7e5');
    settle();
    expect(told(page)).toBeNull();
    expect([...browser.kept.keys()].filter((key) => spare.includes(key))).toEqual([]);
    expect(browser.kept.has('chess-coach.desktop-appearance.v1')).toBe(true);
    expect(lines(browser.open(load)).at(-1)).toEqual(['c4', 'e5']);
  });

  test('keeps what is new by letting go of what the server has, from the thread used longest ago', () => {
    const page = talks();
    // The server has all three as they are now.
    page.run(({ workspace }) => workspace.bring((space) => ({ ...space, threads: space.threads.map((thread, at) => ({ ...thread, carried: { rev: at + 1, changed: thread.changed, parts: {} } })) })));
    settle();
    browser.room = size();
    plays(page, 'e7e5');
    settle();
    expect(told(page)).toBeNull();
    const again = browser.open(load);
    expect(lines(again)).toEqual([['e4'], ['d4'], ['c4', 'e5']]);
    expect(all(again).map((thread) => thread.chat.items.length)).toEqual([0, 2, 2]);
  });

  test('says so once when nothing more can go, and keeps everything when there is room again', () => {
    const page = browser.open(load);
    plays(page, 'e2e4');
    settle();
    browser.room = 10;
    plays(page, 'e7e5');
    settle();
    expect(told(page)).toMatch(/no room left/);
    jest.advanceTimersByTime(20_000);
    plays(page, 'g1f3');
    settle();
    expect(told(page)).toBeNull();
    expect(lines(page)).toEqual([['e4', 'e5', 'Nf3']]);
    browser.room = Number.POSITIVE_INFINITY;
    plays(page, 'b8c6');
    settle();
    expect(lines(browser.open(load))).toEqual([['e4', 'e5', 'Nf3', 'Nc6']]);
  });
});

// browser-version-1.json is what the version before kept: written by it, in a real browser.
describe('the row of boards from before', () => {
  const OLD = 'chess-coach.board';
  const before = () => new FakeBrowser(Object.entries(version1).map(([key, value]) => [key, JSON.stringify(value)] as const));

  test('is threads now, with every board, question and draft', () => {
    browser = before();
    const page = browser.open(load);
    const threads = all(page);
    expect(threads.map(({ boards: [board], asked, draft, chat }) => [board!.subject.kind, asked, draft, chat.sessionId])).toEqual([
      ['play', 'Why is this a good first move?', '', 'example-session-1'],
      ['play', 'And what does the pawn on e5 do?', '', 'example-session-2'],
      ['game', expect.any(String), '', null],
      ['puzzles', null, '', null],
      ['lesson', null, 'A half-written question', null],
    ]);
    expect(new Set(threads.map((thread) => thread.color)).size).toBe(5);
    expect(active(page).id).toBe(version1['chess-coach.boards.v1'].active);
    expect(sans(threads[0]!)).toEqual(['e4', 'e6']);
    // The moves that were tried in the game, and the question that never arrived.
    const game = threads[2]!;
    expect(game.boards[0]!.trial!.line.moves).toHaveLength(2);
    expect(game.cut).toBe(game.chat.items.findLast((item) => item.kind === 'user')!.id);
    expect(threads[4]!.boards[0]!.subject).toMatchObject({ drill: expect.objectContaining({}) });
  });

  test('goes once it is all kept as threads, which are the same after a reload', () => {
    browser = before();
    const page = browser.open(load);
    const threads = all(page);
    expect(keys(OLD)).toHaveLength(5);
    settle();
    expect(keys(OLD)).toEqual([]);
    expect(all(browser.open(load))).toEqual(threads.map((thread) => ({ ...thread, words: thread.cut || thread.chat.sessionId ? 'kept' : 'here' })));
  });

  test('stays when there is no room for the threads', () => {
    browser = before();
    const page = browser.open(load);
    expect(all(page)).toHaveLength(5);
    browser.room = 10;
    settle();
    expect(keys(OLD)).toHaveLength(5);
  });
});

/** The same threads on a laptop and on a phone, with one server between them. Each device is a browser of its own. */
import type * as ClientModule from '@/api/client';
import { FakeBrowser, type FakeWindow } from '../../../../dev/fake-browser';
import { FakeThreads } from '../../../../dev/fake-threads';

import { INITIAL_CHAT_STATE } from '@/features/chat/chatReducer';
import type * as QueueModule from '@/features/puzzle/attemptQueue';

import { goOnOne } from '../store/going';
import type * as HandsModule from '../store/hands';
import { makeShow, startShow } from '../store/layers';
import { lineFrom } from '../store/line';
import type { Thread } from '../store/model';
import type * as MovesModule from '../store/moves';
import type * as SubjectsModule from '../store/subjects';
import type * as ThreadsModule from '../store/threads';
import type * as WorkspaceModule from '../store/workspace';
import type * as ToastModule from '../toast';
import type * as ActionsModule from './actions';
import type * as CarryModule from './carry';

let mockServer: FakeThreads;
jest.mock('@/api/client', () => {
  const actual = jest.requireActual<typeof ClientModule>('@/api/client');
  return { ...actual, api: mockServer.api(actual.ApiError) };
});

const load = () => ({
  ...jest.requireActual<typeof WorkspaceModule>('../store/workspace'),
  ...jest.requireActual<typeof CarryModule>('./carry'),
  threads: jest.requireActual<typeof ThreadsModule>('../store/threads'),
  subjects: jest.requireActual<typeof SubjectsModule>('../store/subjects'),
  move: jest.requireActual<typeof MovesModule>('../store/moves').move,
  actions: jest.requireActual<typeof ActionsModule>('./actions'),
  onFull: jest.requireActual<typeof QueueModule>('@/features/puzzle/attemptQueue').onFull,
  hands: jest.requireActual<typeof HandsModule>('../store/hands'),
  toast: jest.requireActual<typeof ToastModule>('../toast'),
});
type Page = FakeWindow<ReturnType<typeof load>>;

// The first window compiles the whole app, which is not the time of the test that opens it.
beforeAll(() => {
  mockServer = new FakeThreads();
  jest.isolateModules(load);
}, 60_000);

let [atHome, onPhone] = [undefined, undefined] as unknown as [FakeBrowser, FakeBrowser];
beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse('2026-12-24T00:00:00Z') });
  mockServer = new FakeThreads();
  [atHome, onPhone] = [new FakeBrowser(), new FakeBrowser()];
});
afterEach(() => {
  onPhone.end();
  atHome.end();
  jest.useRealTimers();
});

const wait = (ms = 5000) => jest.advanceTimersByTimeAsync(ms);
/** The page as it opens, and as it comes back into sight. */
const opens = async (browser: FakeBrowser): Promise<Page> => {
  const page = browser.open(load);
  page.run(({ carryOn, comeIn }) => {
    carryOn();
    void comeIn();
  });
  await wait(100);
  return page;
};
const comes = async (page: Page) => {
  page.show('visible');
  void page.run(({ comeIn }) => comeIn());
  await wait(100);
};
const hand = (page: Page) => {
  page.tell('pointerdown');
  page.tell('pointerup');
};
const plays = (page: Page, uci: string) => {
  hand(page);
  page.run(({ workspace, move }) => workspace.change((board) => move({ ...board, opponent: null }, uci, Date.now())));
};
const starts = (page: Page) => {
  hand(page);
  page.run(({ actions }) => actions.newThread());
};
const names = (page: Page, name: string) => {
  hand(page);
  page.run(({ actions, workspace }) => actions.renameThread(workspace.active().id, name));
};
const goes = (page: Page, name: string) => page.run(({ actions, workspace }) => actions.openThread(workspace.get().threads.find((one) => one.name === name)!.id));
const deletes = (page: Page, name: string) => {
  hand(page);
  page.run(({ actions, workspace }) => actions.deleteThread(workspace.get().threads.find((one) => one.name === name)!.id));
};
const undoes = (page: Page) => page.run(({ toast }) => toast.pressToast());
const told = (page: Page) => page.run(({ toast }) => toast.toastNow()?.text ?? null);
const all = (page: Page) => page.run(({ workspace }) => workspace.get().threads);
const named = (page: Page, name: string) => all(page).find((one) => one.name === name) ?? null;
const sans = (thread: Thread | null, board = 0) => thread?.boards[board]?.line.moves.map((one) => one.san) ?? null;
const list = (page: Page) => all(page).flatMap((one) => one.name ?? []);
const kept = () => mockServer.asked.filter((what) => what.startsWith('keep'));

const sent = (name: string) => [...mockServer.rows.values()].map(({ text }) => JSON.parse(text!) as Thread).find((one) => one.name === name)!;
/** Two moves that the coach plays out over the board. */
const answer = (start: string) => {
  const step = { says: null, attacks: [], cp: 0 };
  return makeShow({ kind: 'line', title: 'The open game', start, steps: [{ uci: 'e7e5', san: 'e5', ...step }, { uci: 'g1f3', san: 'Nf3', ...step }] }, true);
};

/** A game with a name on the laptop, and the phone that has it on show. */
async function both(): Promise<[Page, Page]> {
  const laptop = await opens(atHome);
  plays(laptop, 'e2e4');
  names(laptop, 'Evening');
  await wait();
  const phone = await opens(onPhone);
  goes(phone, 'Evening');
  await wait();
  return [laptop, phone];
}

describe('a thread from the laptop', () => {
  test('is on the phone, with its boards, its name and its colour', async () => {
    const [laptop, phone] = await both();
    expect(sans(named(phone, 'Evening'))).toEqual(['e4']);
    expect(named(phone, 'Evening')).toMatchObject({ id: named(laptop, 'Evening')!.id, color: named(laptop, 'Evening')!.color });
  });

  test('is not mistaken for the empty thread that the phone began with', async () => {
    const [, phone] = await both();
    const colors = all(phone).map((one) => one.color);
    expect(colors).toHaveLength(2);
    expect(new Set(colors).size).toBe(2);
  });

  test('goes on at the phone, and the laptop has that when somebody looks at it again', async () => {
    const [laptop, phone] = await both();
    laptop.show('hidden');
    plays(phone, 'e7e5');
    names(phone, 'At the bus stop');
    await wait();
    expect(sans(named(laptop, 'Evening'))).toEqual(['e4']);
    await comes(laptop);
    expect(sans(named(laptop, 'At the bus stop'))).toEqual(['e4', 'e5']);
    expect(list(laptop)).toEqual(['At the bus stop']);
  });

  test('is there again after the page was closed, and nothing is sent that is known', async () => {
    const [laptop] = await both();
    laptop.close();
    const before = kept().length;
    const again = await opens(atHome);
    await wait();
    expect(list(again)).toEqual(['Evening']);
    expect(kept().length).toBe(before);
  });

  test('leaves what is being typed where it is typed', async () => {
    const [laptop, phone] = await both();
    const types = (page: Page, draft: string) => page.run(({ workspace }) => workspace.changeThread((now) => ({ ...now, draft })));
    const before = kept().length;
    types(laptop, 'half a question');
    await wait();
    expect(kept().length).toBe(before);
    types(phone, 'another');
    plays(phone, 'e7e5');
    await wait();
    expect([...mockServer.rows.values()].some((row) => row.text?.includes('half a question') || row.text?.includes('another'))).toBe(false);
    await comes(laptop);
    expect(named(laptop, 'Evening')).toMatchObject({ draft: 'half a question' });
    expect(sans(named(laptop, 'Evening'))).toEqual(['e4', 'e5']);
  });

  test('is not sent while nothing has happened in it', async () => {
    const laptop = await opens(atHome);
    laptop.run(({ workspace }) => workspace.changeThread((now) => ({ ...now, draft: 'hm' })));
    await wait();
    expect(kept()).toEqual([]);
  });

  test('goes up at once when the page is left', async () => {
    const laptop = await opens(atHome);
    plays(laptop, 'e2e4');
    laptop.show('hidden');
    laptop.close();
    await wait(50);
    expect(mockServer.rows.size).toBe(1);
  });

  test('goes on after a reload, also when the server is slow and what the page before had sent comes back meanwhile', async () => {
    mockServer.slow = 3000;
    const laptop = await opens(atHome);
    plays(laptop, 'e2e4');
    names(laptop, 'Evening');
    laptop.close();
    const again = await opens(atHome);
    plays(again, 'e7e5');
    names(again, 'Evening game');
    await wait(20_000);
    expect(sans(named(again, 'Evening game'))).toEqual(['e4', 'e5']);
    expect(sent('Evening game').boards[0]!.line.moves).toHaveLength(2);
  });

  test('goes up between the moves of a long game, and not with each of them', async () => {
    const laptop = await opens(atHome);
    for (const uci of ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4', 'g8f6']) {
      plays(laptop, uci);
      await wait(500);
    }
    await wait();
    expect(kept().length).toBe(1);
  });

  test('goes up when the coach has played out a line on it, and not in the middle of that', async () => {
    const [laptop] = await both();
    const before = kept().length;
    names(laptop, 'Night');
    laptop.run(({ workspace }) => workspace.change((board) => startShow(board, answer(board.line.moves[0]!.fen))));
    for (const at of [1, 2]) {
      await wait();
      laptop.run(({ workspace }) => workspace.change(goOnOne));
      expect(named(laptop, 'Night')!.boards[0]!.show).toMatchObject({ at, playing: true });
    }
    await wait();
    expect(kept().length).toBe(before);
    laptop.run(({ workspace }) => workspace.change(goOnOne));
    await wait();
    expect(kept().length).toBe(before + 1);
    expect(sent('Night').boards[0]).toMatchObject({ show: null });
  });

  test('shows the line that the coach was playing out, when the page is left in the middle of it', async () => {
    const [laptop, phone] = await both();
    hand(laptop);
    laptop.run(({ workspace }) => workspace.change((board) => goOnOne(startShow(board, answer(board.line.moves[0]!.fen)))));
    laptop.show('hidden');
    await wait(100);
    await comes(phone);
    expect(named(phone, 'Evening')!.boards[0]!.show).toMatchObject({ at: 1, playing: false });
  });

  test('has the question of the coach on its board, and not the moves that lead up to it', async () => {
    const [laptop, phone] = await both();
    hand(laptop);
    laptop.run(({ workspace }) =>
      workspace.change((board) => {
        const line = lineFrom(board.line.moves[0]!.fen, [{ uci: 'e7e5' }, { uci: 'g1f3' }], 'coach');
        return { ...board, trial: { line: { ...line, cursor: 0 }, before: null, retryOf: null, judged: null, find: null, lead: 2 } };
      }),
    );
    await wait();
    await comes(phone);
    expect(named(phone, 'Evening')!.boards[0]!.trial).toMatchObject({ lead: 2, line: { cursor: 2 } });
    expect(named(laptop, 'Evening')!.boards[0]!.trial).toMatchObject({ lead: 2, line: { cursor: 0 } });
  });

  test('that is too long is said once, also when the page is opened again, and once more after it was kept', async () => {
    const says = expect.stringMatching(/"Long" has grown too long .* Begin a new thread/);
    const laptop = await opens(atHome);
    plays(laptop, 'e2e4');
    names(laptop, 'Long');
    await wait();
    mockServer.largest = 100;
    plays(laptop, 'e7e5');
    await wait();
    expect(told(laptop)).toEqual(says);
    await wait(20_000);
    plays(laptop, 'g1f3');
    await wait();
    expect(told(laptop)).toBeNull();
    laptop.close();
    const again = await opens(atHome);
    await wait();
    expect([told(again), sans(named(again, 'Long'))]).toEqual([null, ['e4', 'e5', 'Nf3']]);
    mockServer.largest = Number.POSITIVE_INFINITY;
    goes(again, 'Long');
    plays(again, 'b8c6');
    await wait();
    expect(sent('Long').boards[0]!.line.moves).toHaveLength(4);
    mockServer.largest = 100;
    plays(again, 'f1b5');
    await wait();
    expect(told(again)).toEqual(says);
  });

  test('that is too long is said when somebody is there to hear it', async () => {
    const laptop = await opens(atHome);
    plays(laptop, 'e2e4');
    names(laptop, 'Long');
    await wait();
    mockServer.largest = 100;
    plays(laptop, 'e7e5');
    laptop.show('hidden');
    await wait(20_000);
    expect(told(laptop)).toBeNull();
    await comes(laptop);
    await wait();
    expect(told(laptop)).toMatch(/too long/);
  });

  test('that is too large stays here, and is not sent again until it changes', async () => {
    mockServer.largest = 100;
    const laptop = await opens(atHome);
    plays(laptop, 'e2e4');
    names(laptop, 'Long');
    await wait();
    starts(laptop);
    await wait();
    expect(kept().length).toBe(1);
    mockServer.largest = Number.POSITIVE_INFINITY;
    goes(laptop, 'Long');
    plays(laptop, 'e7e5');
    await wait();
    expect(mockServer.rows.size).toBe(1);
  });
});

test('a thread that the server trips over does not hold up the others, and goes up when it can', async () => {
  mockServer.trips = 'Unlucky';
  const laptop = await opens(atHome);
  plays(laptop, 'e2e4');
  names(laptop, 'Unlucky');
  starts(laptop);
  plays(laptop, 'd2d4');
  names(laptop, 'Evening');
  await wait();
  expect([...mockServer.rows.values()].map((row) => (JSON.parse(row.text!) as Thread).name)).toEqual(['Evening']);
  mockServer.trips = null;
  await wait(70_000);
  expect(mockServer.rows.size).toBe(2);
});

test('a page of an older version leaves a thread alone that holds what it does not know, and the next page gets it', async () => {
  const [laptop, phone] = await both();
  phone.close();
  // The phone has the next version, in which a board can be of another kind.
  const { id } = named(laptop, 'Evening')!;
  const thread = JSON.parse(mockServer.rows.get(id)!.text!) as { version: number; boards: object[] };
  const newer = JSON.stringify({ ...thread, name: 'From tomorrow', version: thread.version + 1, boards: [...thread.boards, { id: 'b-new', subject: { kind: 'chess960' } }] });
  mockServer.rows.set(id, { rev: 2, at: Date.now(), text: newer });
  await comes(laptop);
  plays(laptop, 'e7e5');
  await wait();
  expect(mockServer.rows.get(id)!.text).toBe(newer);
  // The other threads come and go as ever, and what was not read here is asked for again after the update.
  starts(laptop);
  plays(laptop, 'd2d4');
  names(laptop, 'Evening two');
  await wait();
  expect(mockServer.rows.size).toBe(2);
  expect(sans(named(laptop, 'Evening'))).toEqual(['e4', 'e5']);
  expect(laptop.run(({ workspace }) => workspace.heard().rev)).toBe(1);
});

describe('what both have changed', () => {
  test('is put together, board by board', async () => {
    const [laptop, phone] = await both();
    names(laptop, 'Named at home');
    await wait();
    hand(phone);
    phone.run(({ actions }) => actions.addBoard('start'));
    plays(phone, 'd2d4');
    await wait();
    const thread = named(phone, 'Named at home')!;
    expect([sans(thread, 0), sans(thread, 1)]).toEqual([['e4'], ['d4']]);
    await comes(laptop);
    expect([sans(named(laptop, 'Named at home'), 0), sans(named(laptop, 'Named at home'), 1)]).toEqual([['e4'], ['d4']]);
    expect(kept().length).toBeLessThan(8);
  });

  test('on one board is as on the device that a hand was at last, whichever is heard first', async () => {
    const [laptop, phone] = await both();
    mockServer.away = true;
    plays(laptop, 'c7c5');
    await wait(10_000);
    plays(phone, 'e7e5');
    await wait(10_000);
    mockServer.away = false;
    // The later one goes up first, and the earlier one does not write over it.
    await comes(phone);
    await wait();
    await comes(laptop);
    await wait();
    await comes(phone);
    expect(sans(named(laptop, 'Evening'))).toEqual(['e4', 'e5']);
    expect(sans(named(phone, 'Evening'))).toEqual(['e4', 'e5']);
  });

  test('never by itself: a page that nobody is at does not count as the newer one', async () => {
    const [laptop, phone] = await both();
    plays(phone, 'e7e5');
    await wait(60_000);
    // Something arrives at the laptop, long after the move on the phone.
    laptop.run(({ workspace }) => workspace.change((board) => ({ ...board, orientation: 'black' })));
    await wait();
    expect(sans(named(laptop, 'Evening'))).toEqual(['e4', 'e5']);
    expect(sans(named(phone, 'Evening'))).toEqual(['e4', 'e5']);
  });

  describe('is the order of the boards', () => {
    const hangs = (page: Page, at: number, to: number) => {
      hand(page);
      page.run(({ workspace, threads }) => workspace.update((space) => threads.moveBoard(space, workspace.active().boards[at]!.id, to)));
    };
    const order = (page: Page) => named(page, 'Evening')!.boards.map((_, at) => sans(named(page, 'Evening'), at)!.join(' '));
    const adds = (page: Page, uci: string) => {
      hand(page);
      page.run(({ actions }) => actions.addBoard('start'));
      plays(page, uci);
    };
    /** Two boards, and the phone has turned the one on show since the laptop looked. */
    const turned = async () => {
      const [laptop, phone] = await both();
      adds(laptop, 'd2d4');
      await wait();
      await comes(phone);
      hand(phone);
      phone.run(({ workspace }) => workspace.change((board) => ({ ...board, orientation: 'black' })));
      await wait();
      return [laptop, phone] as const;
    };

    test('and one of them something else: it is as on the device that hung them', async () => {
      const [laptop, phone] = await turned();
      hangs(laptop, 1, 0);
      await wait();
      await comes(phone);
      for (const page of [laptop, phone]) {
        expect(order(page)).toEqual(['d4', 'e4']);
        expect(named(page, 'Evening')!.boards.map((board) => board.orientation).sort()).toEqual(['black', 'white']);
      }
    });

    test.each(['before', 'after'])('and one of them has a board more, from %s the others were hung: it hangs after them', async (when) => {
      const [laptop, phone] = await turned();
      const does = [() => adds(phone, 'c2c4'), () => hangs(laptop, 1, 0)];
      for (const one of when === 'before' ? does : does.toReversed()) {
        one();
        await wait();
      }
      for (const page of [laptop, phone, laptop]) {
        await comes(page);
        await wait();
      }
      for (const page of [laptop, phone]) expect(order(page)).toEqual(['d4', 'e4', 'c4']);
    });

    test('and both have hung them: it is as on the one that did it last', async () => {
      const [laptop, phone] = await both();
      for (const uci of ['d2d4', 'c2c4']) adds(laptop, uci);
      await wait();
      await comes(phone);
      mockServer.away = true;
      hangs(phone, 1, 0);
      await wait();
      hangs(laptop, 2, 0);
      await wait();
      mockServer.away = false;
      for (const page of [laptop, phone, laptop]) {
        await comes(page);
        await wait();
      }
      for (const page of [laptop, phone]) expect(order(page)).toEqual(['c4', 'e4', 'd4']);
    });
  });

  test('without the server is all there when it is back', async () => {
    const [laptop, phone] = await both();
    mockServer.away = true;
    plays(laptop, 'e7e5');
    starts(laptop);
    plays(laptop, 'd2d4');
    names(laptop, 'Offline');
    await wait();
    laptop.close();
    const again = await opens(atHome);
    await wait();
    expect(list(again).sort()).toEqual(['Evening', 'Offline']);
    mockServer.away = false;
    await comes(again);
    await wait();
    await comes(phone);
    expect(list(phone).sort()).toEqual(['Evening', 'Offline']);
    expect(sans(named(phone, 'Evening'))).toEqual(['e4', 'e5']);
  });

  const says = (page: Page, id: string, cut = false) =>
    page.run(({ workspace }) =>
      workspace.changeThread((now) => ({
        ...now,
        asked: 'Why?',
        words: 'kept',
        cut: cut ? id : null,
        chat: { ...INITIAL_CHAT_STATE, sessionId: 's1', items: [...now.chat.items, { kind: 'user', id, text: id, createdAt: new Date().toISOString(), local: 1 }] },
      })),
    );

  test('and said in turns stands in the order in which it was said', async () => {
    const [laptop, phone] = await both();
    for (const [page, id] of [[laptop, 'one'], [phone, 'two'], [laptop, 'three'], [phone, 'four'], [phone, 'five'], [laptop, 'six']] as const) {
      says(page, id);
      await wait(200);
    }
    await wait();
    await comes(laptop);
    await comes(phone);
    for (const page of [laptop, phone]) expect(named(page, 'Evening')!.chat.items.map((item) => item.id)).toEqual(['one', 'two', 'three', 'four', 'five', 'six']);
  });

  test('and said: both remarks stand there, and what waits to be sent stays with whoever wrote it', async () => {
    const [laptop, phone] = await both();
    says(laptop, 'at home');
    says(phone, 'on the way');
    says(phone, 'unsent', true);
    await wait();
    await comes(laptop);
    await comes(phone);
    expect(named(laptop, 'Evening')!.chat.items.map((item) => item.id).sort()).toEqual(['at home', 'on the way']);
    expect(named(phone, 'Evening')!.chat.items.map((item) => item.id).sort()).toEqual(['at home', 'on the way', 'unsent']);
    expect(named(phone, 'Evening')).toMatchObject({ cut: 'unsent' });
  });
});

describe('nothing changes under a hand', () => {
  test('the thread that somebody is at takes the newer state when the hands rest', async () => {
    const [laptop, phone] = await both();
    plays(phone, 'e7e5');
    await wait();
    laptop.tell('pointerdown');
    void laptop.run(({ comeIn }) => comeIn());
    await wait(60_000);
    expect(sans(named(laptop, 'Evening'))).toEqual(['e4']);
    laptop.tell('pointerup');
    await wait(1000);
    expect(sans(named(laptop, 'Evening'))).toEqual(['e4']);
    await wait(2000);
    expect(sans(named(laptop, 'Evening'))).toEqual(['e4', 'e5']);
  });

  test('the other threads need not wait for it', async () => {
    const [laptop, phone] = await both();
    plays(phone, 'e7e5');
    starts(phone);
    plays(phone, 'd2d4');
    names(phone, 'New');
    await wait();
    laptop.tell('pointerdown');
    void laptop.run(({ comeIn }) => comeIn());
    await wait(100);
    expect(list(laptop)).toEqual(['Evening', 'New']);
    expect(sans(named(laptop, 'Evening'))).toEqual(['e4']);
  });

  test('a clock that runs is not taken away from who is thinking', async () => {
    const [laptop, phone] = await both();
    laptop.run(({ workspace }) =>
      workspace.change((board) => (board.subject.kind === 'play' ? { ...board, subject: { ...board.subject, clock: { base: 1000, add: 0, white: 1000, black: 1000, since: 1 } } } : board)),
    );
    names(phone, 'Later');
    await wait();
    await comes(laptop);
    await wait(30_000);
    expect(list(laptop)).toEqual(['Evening']);
  });

  const playThrough = (page: Page) => {
    hand(page);
    page.run(({ workspace }) => workspace.change((board) => ({ ...board, line: { ...board.line, cursor: 0 }, runs: true })));
  };

  test('what plays is played to its end for who began that here last', async () => {
    const [laptop, phone] = await both();
    names(phone, 'Night');
    await wait();
    playThrough(laptop);
    await comes(laptop);
    await wait(30_000);
    expect(list(laptop)).toEqual(['Evening']);
    laptop.run(({ workspace }) => workspace.change(goOnOne));
    laptop.run(({ workspace }) => workspace.change((board) => ({ ...board, runs: false })));
    await wait();
    expect(list(laptop)).toEqual(['Night']);
  });

  test('what plays with nobody there gives way to a hand on another device', async () => {
    const [laptop, phone] = await both();
    playThrough(laptop);
    await wait();
    names(phone, 'Night');
    await wait();
    await comes(laptop);
    expect(list(laptop)).toEqual(['Night']);
  });

  test('a board that another device has changed does not play by itself', async () => {
    const [laptop, phone] = await both();
    phone.run(({ workspace }) => workspace.change((board) => ({ ...board, line: { ...board.line, cursor: 0 }, runs: true })));
    phone.show('hidden');
    await wait(100);
    await comes(laptop);
    expect(named(laptop, 'Evening')!.boards[0]).toMatchObject({ runs: false, line: { cursor: 0 } });
  });

  test('somebody who sits down at a page that was open all the while gets the newer state before the first press', async () => {
    const [laptop, phone] = await both();
    plays(phone, 'e7e5');
    await wait(120_000);
    laptop.run(({ comeIn, hands }) => hands.onReturn(() => void comeIn()));
    laptop.tell('pointermove', { buttons: 0 });
    await wait(100);
    expect(sans(named(laptop, 'Evening'))).toEqual(['e4', 'e5']);
  });
});

describe('a thread that is deleted', () => {
  test('goes from every device, and with a word from the one that has it on show', async () => {
    const [laptop, phone] = await both();
    deletes(phone, 'Evening');
    await wait();
    await comes(laptop);
    expect(list(laptop)).toEqual([]);
    expect(told(laptop)).toBe('You deleted "Evening" on another device.');
    await wait();
    expect([...mockServer.rows.values()].map((row) => row.text)).toEqual([null]);
  });

  test('comes back everywhere with Undo, before the server has heard of it and after', async () => {
    const [laptop, phone] = await both();
    deletes(phone, 'Evening');
    undoes(phone);
    await wait();
    expect(mockServer.asked.some((what) => what.startsWith('drop'))).toBe(false);
    deletes(phone, 'Evening');
    await wait();
    await comes(laptop);
    expect(list(laptop)).toEqual([]);
    undoes(phone);
    await wait();
    await comes(laptop);
    expect([list(phone), list(laptop)]).toEqual([['Evening'], ['Evening']]);
    expect(sans(named(laptop, 'Evening'))).toEqual(['e4']);
  });

  test('comes back everywhere with Undo on the other device, with its conversation', async () => {
    const [laptop, phone] = await both();
    for (const page of [laptop, phone]) page.run(({ workspace }) => workspace.changeThread((now) => ({ ...now, asked: 'Why?', chat: { ...now.chat, sessionId: 's1' } })));
    await wait();
    deletes(phone, 'Evening');
    await wait();
    await comes(laptop);
    undoes(laptop);
    await wait();
    await comes(phone);
    expect(mockServer.restored).toEqual(['s1']);
    expect([list(phone), list(laptop)]).toEqual([['Evening'], ['Evening']]);
  });

  test('without the server goes when it is back, also from the next page', async () => {
    const [laptop, phone] = await both();
    mockServer.away = true;
    deletes(laptop, 'Evening');
    await wait();
    laptop.close();
    mockServer.away = false;
    const again = await opens(atHome);
    expect(list(again)).toEqual([]);
    await wait();
    await comes(phone);
    expect(list(phone)).toEqual([]);
  });

  test('does not come back because somebody has gone on with it elsewhere', async () => {
    const [laptop, phone] = await both();
    mockServer.away = true;
    plays(laptop, 'e7e5');
    await wait();
    mockServer.away = false;
    deletes(phone, 'Evening');
    await wait();
    await comes(laptop);
    await wait();
    expect(list(laptop)).toEqual([]);
    expect(told(laptop)).toBe('You deleted "Evening" on another device.');
    await comes(phone);
    expect(list(phone)).toEqual([]);
  });

  test('goes also from a device that has sent it and has not heard of any other since', async () => {
    const [laptop, phone] = [await opens(atHome), await opens(onPhone)];
    plays(laptop, 'd2d4');
    await wait();
    plays(phone, 'e2e4');
    names(phone, 'Evening');
    await wait();
    phone.close();
    await comes(laptop);
    deletes(laptop, 'Evening');
    await wait();
    expect(list(await opens(onPhone))).toEqual([]);
  });

  test('goes from the server also when no page heard that it had arrived there', async () => {
    const laptop = await opens(atHome);
    plays(laptop, 'e2e4');
    names(laptop, 'Brief');
    laptop.close();
    await wait(50);
    expect(mockServer.rows.size).toBe(1);
    mockServer.away = true;
    const again = await opens(atHome);
    deletes(again, 'Brief');
    await wait();
    mockServer.away = false;
    await comes(again);
    await wait();
    expect(list(again)).toEqual([]);
    expect([...mockServer.rows.values()].map((row) => row.text)).toEqual([null]);
  });

  test('while it is on its way for the first time is deleted there too', async () => {
    const laptop = await opens(atHome);
    plays(laptop, 'e2e4');
    names(laptop, 'Brief');
    await wait(2010);
    expect(kept().length).toBe(1);
    deletes(laptop, 'Brief');
    await wait();
    expect([...mockServer.rows.values()].map((row) => row.text)).toEqual([null]);
  });
});

describe('one conversation', () => {
  const CHAT = { session_id: 's1', name: 'Morphy', color: 'teal', message: 'Why?', board: null, about: null, used_at: '2026-12-23T00:00:00Z', started_at: '2026-12-23T00:00:00Z' };
  const opensChat = (page: Page) =>
    page.run(({ workspace, actions }) => {
      workspace.update((space) => ({ ...space, known: [CHAT] as never }));
      actions.openThread('s1');
    });

  test('that two devices open for the first time is one thread on both', async () => {
    const [laptop, phone] = [await opens(atHome), await opens(onPhone)];
    opensChat(laptop);
    opensChat(phone);
    plays(phone, 'e2e4');
    await wait();
    await comes(laptop);
    await comes(phone);
    for (const page of [laptop, phone]) expect(all(page).filter((one) => one.chat.sessionId === 's1')).toHaveLength(1);
    expect(sans(named(laptop, 'Morphy'))).toEqual(['e4']);
    expect(named(laptop, 'Morphy')!.boards).toHaveLength(1);
  });

  test('that two devices have had a thread for all along is one of the two, with the boards of both', async () => {
    const [laptop, phone] = [await opens(atHome), await opens(onPhone)];
    mockServer.away = true;
    for (const [page, id, uci] of [
      [laptop, 't-b', 'e2e4'],
      [phone, 't-a', 'd2d4'],
    ] as const) {
      page.run(({ workspace, threads, newId }) => workspace.update((space) => threads.addThread(space, threads.makeThread(id, 'teal', [{ ...space.threads[0]!.boards[0]!, id: newId() }], { name: 'Old' }), Date.now())));
      plays(page, uci);
      page.run(({ workspace }) => workspace.changeThread((now) => ({ ...now, chat: { ...now.chat, sessionId: 's1' } })));
    }
    await wait();
    mockServer.away = false;
    for (const page of [laptop, phone, laptop, phone, laptop]) {
      await comes(page);
      await wait();
    }
    for (const page of [laptop, phone]) {
      const threads = all(page).filter((one) => one.chat.sessionId === 's1');
      expect(threads).toHaveLength(1);
      expect(threads[0]!.boards.map((_, at) => sans(threads[0]!, at)).sort()).toEqual([['d4'], ['e4']]);
    }
    expect([...mockServer.rows.values()].filter((row) => row.text !== null)).toHaveLength(1);
  });
});

describe('who it is about', () => {
  test('nobody yet: a first visit sends nothing, and what was done in it is the new player’s at its end', async () => {
    const laptop = await opens(atHome);
    laptop.run(({ workspace }) => workspace.openAs('new'));
    plays(laptop, 'e2e4');
    await wait();
    expect(mockServer.asked.filter((what) => what !== 'threads')).toEqual([]);
    laptop.run(({ workspace }) => workspace.handTo('example_player'));
    await wait();
    expect(mockServer.rows.size).toBe(1);
  });

  test('somebody else while the question about the one before is still on its way: their threads come in as well', async () => {
    await both();
    const page = new FakeBrowser().open(load);
    page.run(({ carryOn, comeIn }) => {
      carryOn();
      void comeIn();
    });
    page.run(({ workspace }) => workspace.openAs('example_player'));
    await wait(100);
    expect(list(page)).toEqual(['Evening']);
  });

  test('a fresh start does not bring back what could not be drawn', async () => {
    const [laptop, phone] = await both();
    laptop.run(({ workspace }) => workspace.startFresh());
    laptop.close();
    const fresh = await opens(atHome);
    expect(list(fresh)).toEqual([]);
    starts(phone);
    plays(phone, 'd2d4');
    names(phone, 'After');
    await wait();
    await comes(fresh);
    expect(list(fresh)).toEqual(['After']);
  });

  test('a server that has lost its threads gets them again, once', async () => {
    const [laptop, phone] = await both();
    starts(laptop);
    plays(laptop, 'd2d4');
    names(laptop, 'Second');
    await wait();
    await comes(phone);
    mockServer.rows.clear();
    await comes(laptop);
    await wait();
    await comes(phone);
    await wait();
    expect(mockServer.rows.size).toBe(2);
    expect([list(phone).sort(), list(laptop).sort()]).toEqual([['Evening', 'Second'], ['Evening', 'Second']]);
  });

  test('also when another device has filled it again meanwhile, and its numbers are as high as before', async () => {
    const [laptop, phone] = await both();
    names(laptop, 'Evening game');
    await wait();
    await comes(phone);
    mockServer.rows.clear();
    await comes(phone);
    await wait();
    // Other threads of the phone bring the numbers past the last one that the laptop has heard.
    for (const uci of ['d2d4', 'c2c4', 'g1f3']) {
      starts(phone);
      plays(phone, uci);
      await wait();
    }
    plays(laptop, 'e7e5');
    await wait();
    await comes(phone);
    expect(sans(named(phone, 'Evening game'))).toEqual(['e4', 'e5']);
    expect(all(laptop).filter((one) => one.carried)).toHaveLength(4);
  });
});

describe('two windows of one browser', () => {
  test('and a phone have the same, and only one of them sends it', async () => {
    const [laptop, phone] = await both();
    const second = await opens(atHome);
    const before = kept().length;
    plays(laptop, 'e7e5');
    await wait();
    expect(kept().length).toBe(before + 1);
    expect(sans(named(second, 'Evening'))).toEqual(['e4', 'e5']);
    plays(phone, 'g1f3');
    await wait(100);
    await comes(phone);
    await wait();
    await comes(second);
    await wait();
    expect(sans(named(laptop, 'Evening'))).toEqual(sans(named(second, 'Evening')));
    expect(sans(named(laptop, 'Evening'))).toEqual(sans(named(phone, 'Evening')));
  });

  test('both lose a thread that the phone deletes, also the one that has it on show', async () => {
    const [laptop, phone] = await both();
    const second = await opens(atHome);
    deletes(phone, 'Evening');
    await wait();
    await comes(laptop);
    await wait();
    await comes(second);
    await wait();
    await comes(laptop);
    expect([list(laptop), list(second)]).toEqual([[], []]);
  });
});

describe('the threads of a player this page is not about, before the browser forgets them', () => {
  /** A window about the friend with a game in it, and beside it one about the usual player that asks for nothing by itself. */
  async function besides(): Promise<[Page, Page]> {
    atHome.kept.set('chess-coach.player.v1', 'friend');
    const theirs = await opens(atHome);
    plays(theirs, 'e2e4');
    names(theirs, 'Evening');
    await wait();
    atHome.kept.delete('chess-coach.player.v1');
    return [theirs, atHome.open(load)];
  }
  /** What the friend does is written down, and does not go up by itself. */
  const quietly = async (what: () => void) => {
    mockServer.away = true;
    what();
    await wait(3000);
    mockServer.away = false;
  };
  const goUp = async (page: Page) => {
    const names = page.run(({ allGoUp }) => allGoUp('friend'));
    await wait(1000);
    return names;
  };

  test('go up from here, and the window that is open on them goes on from there', async () => {
    const [theirs, mine] = await besides();
    await quietly(() => plays(theirs, 'e7e5'));
    expect(await goUp(mine)).toEqual([]);
    expect(sent('Evening').boards[0]!.line.moves).toHaveLength(2);
    expect(list(mine)).toEqual([]);
    const before = kept().length;
    await wait();
    expect(sans(named(theirs, 'Evening'))).toEqual(['e4', 'e5']);
    expect(kept().length).toBe(before);
    plays(theirs, 'g1f3');
    await wait();
    expect(sent('Evening').boards[0]!.line.moves).toHaveLength(3);
    expect(kept().length).toBe(before + 1);
  });

  test('are put together with what another device has made of them', async () => {
    const [theirs, mine] = await besides();
    onPhone.kept.set('chess-coach.player.v1', 'friend');
    const phone = await opens(onPhone);
    await quietly(() => plays(theirs, 'e7e5'));
    theirs.close();
    names(phone, 'Nothing');
    goes(phone, 'Evening');
    names(phone, 'At the bus stop');
    await wait();
    expect(await goUp(mine)).toEqual([]);
    expect(sent('At the bus stop').boards[0]!.line.moves).toHaveLength(2);
    atHome.kept.set('chess-coach.player.v1', 'friend');
    const again = await opens(atHome);
    expect(sans(named(again, 'At the bus stop'))).toEqual(['e4', 'e5']);
  });

  test('that another device has deleted go without a word on this page', async () => {
    const [theirs, mine] = await besides();
    onPhone.kept.set('chess-coach.player.v1', 'friend');
    const phone = await opens(onPhone);
    await quietly(() => plays(theirs, 'e7e5'));
    theirs.close();
    deletes(phone, 'Evening');
    await wait();
    expect(await goUp(mine)).toEqual([]);
    expect([told(mine), list(mine)]).toEqual([null, []]);
    expect([...mockServer.rows.values()].map((row) => row.text)).toEqual([null]);
    expect([...atHome.kept.values()].some((text) => text.includes('Evening'))).toBe(false);
  });
});

describe('a server with no room for more', () => {
  const NO_ROOM = 'This cannot be kept.';
  /** Past the next time that what did not go up is tried again. */
  const NEXT_TRY = 70_000;
  /** What the player is told from here on. */
  const listens = (page: Page) =>
    page.run(({ onFull }) => {
      const heard: string[] = [];
      onFull((says) => heard.push(says));
      return heard;
    });

  test('is told of once, however often the thread is tried, and has the thread once there is room', async () => {
    const laptop = await opens(atHome);
    const heard = listens(laptop);
    mockServer.full = true;
    plays(laptop, 'e2e4');
    names(laptop, 'Evening');
    await wait();
    expect(heard).toEqual([NO_ROOM]);
    const before = kept().length;
    for (let tries = 0; tries < 3; tries += 1) await wait(NEXT_TRY);
    plays(laptop, 'e7e5');
    await wait();
    expect(kept().length).toBeGreaterThan(before + 2);
    mockServer.full = false;
    await wait(NEXT_TRY);
    expect(sent('Evening').boards[0]!.line.moves).toHaveLength(2);
    expect(heard).toEqual([NO_ROOM]);
  });

  test('is told of again when it had room in between', async () => {
    const laptop = await opens(atHome);
    const heard = listens(laptop);
    for (const uci of ['e2e4', 'e7e5']) {
      mockServer.full = true;
      plays(laptop, uci);
      await wait();
      mockServer.full = false;
      await wait(NEXT_TRY);
    }
    expect(heard).toEqual([NO_ROOM, NO_ROOM]);
  });

  test('is not told of again because a thread that got shorter was kept', async () => {
    const laptop = await opens(atHome);
    const heard = listens(laptop);
    plays(laptop, 'e2e4');
    names(laptop, 'A long name for an evening');
    await wait();
    const { id } = named(laptop, 'A long name for an evening')!;
    mockServer.full = true;
    starts(laptop);
    plays(laptop, 'd2d4');
    await wait();
    hand(laptop);
    laptop.run(({ actions }) => actions.renameThread(id, 'Short'));
    await wait();
    expect(sent('Short').id).toBe(id);
    await wait(NEXT_TRY);
    expect(heard).toEqual([NO_ROOM]);
  });

  test('is not told of again because the thread that it refused got shorter and was kept', async () => {
    const laptop = await opens(atHome);
    const heard = listens(laptop);
    plays(laptop, 'e2e4');
    names(laptop, 'A name for an evening');
    await wait();
    mockServer.full = true;
    names(laptop, 'A name for an evening with friends');
    await wait();
    expect(heard).toEqual([NO_ROOM]);
    names(laptop, 'Short');
    await wait();
    plays(laptop, 'e7e5');
    await wait();
    expect(sent('Short').boards[0]!.line.moves).toHaveLength(1);
    expect(heard).toEqual([NO_ROOM]);
  });

  test('is told of again when it took a new thread in between', async () => {
    const laptop = await opens(atHome);
    const heard = listens(laptop);
    plays(laptop, 'e2e4');
    names(laptop, 'Evening');
    await wait();
    mockServer.full = true;
    names(laptop, 'Evening with friends');
    await wait();
    names(laptop, 'Eve');
    await wait();
    mockServer.full = false;
    starts(laptop);
    plays(laptop, 'd2d4');
    await wait();
    mockServer.full = true;
    plays(laptop, 'd7d5');
    await wait();
    expect(heard).toEqual([NO_ROOM, NO_ROOM]);
  });

  test('is told of when somebody is there to hear it', async () => {
    const laptop = await opens(atHome);
    const heard = listens(laptop);
    mockServer.full = true;
    plays(laptop, 'e2e4');
    laptop.show('hidden');
    await wait(20_000);
    expect(kept().length).toBeGreaterThan(1);
    expect(heard).toEqual([]);
    await comes(laptop);
    await wait();
    expect(heard).toEqual([NO_ROOM]);
  });
});

test('words that a full browser had to let go of stay on the server', async () => {
  const laptop = await opens(atHome);
  plays(laptop, 'e2e4');
  names(laptop, 'Talk');
  laptop.run(({ workspace }) =>
    workspace.changeThread((now) => ({ ...now, asked: 'Why?', chat: { ...now.chat, sessionId: 's1', items: [{ kind: 'user', id: 'long', text: 'x'.repeat(5000), createdAt: '2026-12-24T00:00:00Z', local: 0 }] } })),
  );
  await wait();
  const used = [...atHome.kept].reduce((sum, [name, text]) => sum + name.length + text.length, 0);
  atHome.room = used + 1000;
  starts(laptop);
  plays(laptop, 'd2d4');
  names(laptop, 'New');
  await wait();
  expect([...atHome.kept.values()].some((text) => text.includes('xxxxx'))).toBe(false);
  laptop.close();
  atHome.room = Number.POSITIVE_INFINITY;
  const again = await opens(atHome);
  goes(again, 'Talk');
  names(again, 'Talk, again');
  await wait();
  expect([...mockServer.rows.values()].some((row) => row.text?.includes('xxxxx') && row.text.includes('Talk, again'))).toBe(true);
  expect(named(again, 'Talk, again')!.chat.items).toHaveLength(1);
});

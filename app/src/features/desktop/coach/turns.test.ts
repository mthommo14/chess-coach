/** Asking the coach from a thread, when the answer comes whole, is cut off, or never came. */
import { FakeBrowser, type FakeWindow } from '../../../../dev/fake-browser';

import type * as ClientModule from '@/api/client';
import type { BoardEvent, ChatEvent, ChatTurn, Heard, PlayStart, PuzzleSetSummary } from '@/api/types';

import type * as ToastModule from '../toast';
import type * as LayersModule from '../store/layers';
import type * as LineModule from '../store/line';
import type * as MovesModule from '../store/moves';
import type * as PlayModule from '../store/play';
import type * as ThreadsModule from '../store/threads';
import type * as WorkspaceModule from '../store/workspace';
import type * as TurnsModule from './turns';

type Tell = (event: ChatEvent) => void;
const mockStream = jest.fn();
const mockApi = {
  chat: jest.fn(),
  chats: jest.fn(),
  changeChat: jest.fn(),
  interrupt: jest.fn(),
  hear: jest.fn(),
  jobs: jest.fn(),
  walk: jest.fn(),
};
jest.mock('@/api/client', () => ({ ...jest.requireActual<object>('@/api/client'), streamChat: (...args: unknown[]) => mockStream(...args) as unknown, api: mockApi }));

const load = () => ({
  ...jest.requireActual<typeof WorkspaceModule>('../store/workspace'),
  ...jest.requireActual<typeof TurnsModule>('./turns'),
  threads: jest.requireActual<typeof ThreadsModule>('../store/threads'),
  move: jest.requireActual<typeof MovesModule>('../store/moves').move,
  engineMove: jest.requireActual<typeof PlayModule>('../store/play').engineMove,
  playFen: jest.requireActual<typeof PlayModule>('../store/play').playFen,
  endShow: jest.requireActual<typeof LayersModule>('../store/layers').endShow,
  outOf: jest.requireActual<typeof LayersModule>('../store/layers').outOf,
  shownFen: jest.requireActual<typeof LineModule>('../store/line').shownFen,
  ApiError: jest.requireMock<typeof ClientModule>('@/api/client').ApiError,
  toast: jest.requireActual<typeof ToastModule>('../toast').toastNow,
});
type Page = FakeWindow<ReturnType<typeof load>>;

const text = (words: string): ChatEvent => ({ event: 'text_delta', data: { text: words } });
const DONE: ChatEvent = { event: 'done', data: {} };
const turn = (set: Partial<ChatTurn> = {}): ChatTurn => ({ id: 1, message: 'Why?', board: null, status: 'done', events: [text('Take the knight.')], created_at: new Date().toISOString(), heard: null, ...set });

/** The server takes the question and says this much; then the answer is whole, or the connection goes. */
const answers = (events: readonly ChatEvent[], completed = true) => async (_: unknown, tell: Tell) => {
  tell({ event: 'session', data: { session_id: 's1', turn: 1 } });
  events.forEach(tell);
  return { completed };
};

let browser: FakeBrowser;
let page: Page;
beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse('2026-12-24T00:00:00Z') });
  jest.resetAllMocks();
  mockApi.changeChat.mockResolvedValue({});
  mockApi.jobs.mockResolvedValue([]);
  mockApi.chats.mockResolvedValue({ chats: [] });
  browser = new FakeBrowser();
  page = browser.open(load);
});
afterEach(() => {
  browser.end();
  jest.useRealTimers();
});

const wait = (ms = 100) => jest.advanceTimersByTimeAsync(ms);
const thread = (on = page) => on.run(({ workspace }) => workspace.active());
const asks = (words = 'Why?') => page.run(({ workspace, askIn }) => askIn(workspace.active().id, words));
const words = (on = page) =>
  thread(on).chat.items.map((item) => (item.kind === 'assistant' ? item.parts.map((part) => (part.kind === 'text' ? part.text : part.kind)).join('') : item.text));
const starts = () => page.run(({ workspace, threads, newId }) => workspace.update((space) => threads.newThread(space, { thread: newId(), board: newId() }, Date.now())));
/** What a board that the coach puts up asks its window for. */
const moving = (on: Page) => {
  on.run(() => Object.assign(window, { matchMedia: () => ({ matches: false }) }));
  return on;
};

describe('what the player says about an answer', () => {
  const heard = () => thread().chat.items.map((item) => (item.kind === 'assistant' ? (item.heard ?? null) : 'asked'));
  const says = (given: Heard | null) => page.run(({ workspace, hearIn }) => hearIn(workspace.active().id, 1, given));
  beforeEach(async () => {
    mockStream.mockImplementation(answers([text('Take the knight.'), DONE]));
    asks();
    await wait();
  });

  test('stands there at once and goes to the server with the number of the answer', () => {
    mockApi.hear.mockReturnValue(new Promise(() => undefined));
    const missed: Heard = { verdict: 'missed', words: 'I asked about the bishop' };
    says(missed);
    expect(heard()).toEqual(['asked', missed]);
    expect(mockApi.hear).toHaveBeenCalledWith('s1', 1, missed);
    says(null);
    expect(heard()).toEqual(['asked', null]);
  });

  test('goes back to what it was when the server does not keep it, and says so', async () => {
    mockApi.hear.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('away'));
    says({ verdict: 'helped', words: null });
    await wait();
    says({ verdict: 'wrong', words: null });
    await wait();
    expect(heard()).toEqual(['asked', { verdict: 'helped', words: null }]);
    expect(page.run(({ toast }) => toast())).toMatchObject({ tone: 'error' });
  });
});

test('a set that the coach made opens on the board by itself', async () => {
  const set = { id: 'set1', title: 'Three forks', first_fen: null, orientation: 'white' } as unknown as PuzzleSetSummary;
  mockStream.mockImplementation(answers([{ event: 'puzzle_set', data: { set } }, DONE]));
  asks('Three more like it');
  await wait();
  expect(page.run(({ workspace }) => workspace.onShow())).toMatchObject({ subject: { kind: 'puzzles', id: 'set1' } });
});

test('a game that the coach sets up stands on the board, with the clock that was asked for', async () => {
  const start = { id: 'p1', title: 'Play on against Stockfish', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', color: 'white', level: 4, goal: null, place: 'here' } as const;
  mockStream.mockImplementation(answers([{ event: 'play', data: { ...start, clock: { minutes: 30, seconds: 10 } } }, DONE]));
  asks('A game, thirty minutes each');
  await wait();
  const board = () => page.run(({ workspace }) => workspace.onShow());
  expect(board()).toMatchObject({ opponent: 4, side: 'white', subject: { kind: 'play', clock: { base: 1_800_000, add: 10_000, white: 1_800_000, since: null } } });
  mockStream.mockImplementation(answers([{ event: 'play', data: { ...start, clock: null } }, DONE]));
  asks('And one without a clock');
  await wait();
  expect(board()).toMatchObject({ opponent: 4, subject: { clock: null } });
});

test('what the coach puts in the place of a game leaves that game in the thread, each of them', async () => {
  const fen = '4k3/8/8/8/8/8/4P3/4K2R w K - 0 1';
  const sets = (id: string): ChatEvent => ({ event: 'board', data: { id, kind: 'position', place: 'here', fen, orientation: 'white', caption: 'A rook', arrows: [], highlights: [], moves: [], prompt: null, answers: [], answer_kind: null } });
  /** One move of the player's and Stockfish's answer, in the thread that is open. */
  const plays = (mine: string, answer: string) =>
    page.run(({ workspace, move, engineMove, playFen }) =>
      workspace.change((board) => {
        const moved = move({ ...board, opponent: 4 }, mine, 0);
        return engineMove(moved, playFen(moved), answer, 1);
      }),
    );
  const told = async (event: ChatEvent) => {
    mockStream.mockImplementation(answers([event, DONE]));
    asks('Set it up here');
    await wait();
  };
  const lines = () => thread().boards.map(({ line }) => line.moves.map(({ san }) => san).join(' '));
  plays('e2e4', 'e7e5');
  await told(sets('one'));
  plays('e2e4', 'e8d7');
  await told(sets('two'));
  plays('h1h7', 'e8d8');
  await told({ event: 'play', data: { id: 'p1', title: 'A game', fen, color: 'white', level: 4, goal: null, place: 'here', clock: null } });
  expect(lines()).toEqual(['e4 e5', 'e4 Kd7', 'Rh7 Kd8', '']);
  expect(thread().active).toBe(thread().boards[3]!.id);
});

describe('a question that is sent while the coach answers', () => {
  const later = (draft: string) =>
    page.run(({ workspace, askLater }) => {
      workspace.changeThread((now) => ({ ...now, draft }), workspace.active().id);
      askLater(workspace.active().id);
    });
  const after = (events: readonly ChatEvent[], completed = true) => async (_: unknown, tell: Tell) => {
    tell({ event: 'session', data: { session_id: 's1', turn: 1 } });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    events.forEach(tell);
    return { completed };
  };

  test('goes out by itself after the answer', async () => {
    mockApi.chat.mockResolvedValue([turn()]);
    mockStream.mockImplementation(after([text('Take the knight.'), DONE]));
    asks('Why?');
    await wait();
    later('And then?');
    await wait();
    expect(words()).not.toContain('And then?');
    expect(thread().draft).toBe('And then?');
    await wait(3000);
    expect(words()).toEqual(['Why?', 'Take the knight.', 'And then?', 'Take the knight.']);
    expect(thread()).toMatchObject({ draft: '', later: false });
  });

  test('goes out also when the move that the coach asked for was played meanwhile and taken back', async () => {
    const find: BoardEvent = { id: 'f', kind: 'find_move', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', orientation: 'white', caption: 'Your move', arrows: [], highlights: [], moves: [], prompt: 'Which?', answers: [{ uci: 'e2e4', san: 'e4', win: 53 }], answer_kind: null };
    moving(page);
    // Before the next question goes out, the talk is read once more.
    mockApi.chat.mockResolvedValue([turn({ events: [{ event: 'board', data: find }, text('Take the knight.')] })]);
    mockStream.mockImplementationOnce(async (question: unknown, tell: Tell) => {
      tell({ event: 'board', data: find });
      return after([text('Take the knight.'), DONE])(question, tell);
    });
    mockStream.mockImplementation(answers([text('Then the bishop.'), DONE]));
    asks('Why?');
    await wait();
    page.run(({ workspace, move, answerCoach }) => {
      workspace.change((board) => move(board, 'e2e4', 0));
      answerCoach(workspace.onShow().id);
    });
    page.run(({ workspace, outOf }) => workspace.change(outOf));
    later('And then?');
    await wait(3000);
    expect(words()).toEqual(['Why?', 'boardTake the knight.', 'And then?', 'Then the bishop.']);
    expect(thread()).toMatchObject({ draft: '', later: false });
  });

  test('stays in the box when the answer failed', async () => {
    mockStream.mockImplementation(after([{ event: 'error', data: { message: 'It broke.' } } as ChatEvent]));
    asks('Why?');
    await wait();
    later('And then?');
    await wait(3000);
    expect(thread()).toMatchObject({ draft: 'And then?', later: false });
    expect(mockStream).toHaveBeenCalledTimes(1);
  });
});

test('a second question sent while the words of the thread are read stays in the box and goes out after the first', async () => {
  mockStream.mockImplementation(answers([text('Take the knight.'), DONE]));
  asks();
  await wait(1000);
  page.close();
  const again = browser.open(load);
  let arrive!: (turns: readonly ChatTurn[]) => void;
  mockApi.chat.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
  const writes = (draft: string) =>
    again.run(({ workspace, askIn }) => {
      workspace.changeThread((now) => ({ ...now, draft }));
      return askIn(workspace.active().id, draft);
    });
  expect(writes('And the bishop?')).toBe(true);
  expect(writes('Or the rook?')).toBe(false);
  expect(thread(again).draft).toBe('Or the rook?');
  again.run(({ workspace, askLater }) => askLater(workspace.active().id));
  await wait();
  // Before the question that waited goes out, the talk is read once more.
  mockApi.chat.mockResolvedValue([turn(), turn({ id: 2, message: 'And the bishop?' })]);
  arrive([turn()]);
  await wait(1000);
  const answer = 'Take the knight.';
  expect(words(again)).toEqual(['Why?', answer, 'And the bishop?', answer, 'Or the rook?', answer]);
  expect(thread(again)).toMatchObject({ draft: '', later: false });
});

test('an answer stands under its question, with the thread named after it', async () => {
  mockStream.mockImplementation(answers([text('Take the knight.'), DONE]));
  expect(asks()).toBe(true);
  await wait();
  expect(words()).toEqual(['Why?', 'Take the knight.']);
  expect(thread()).toMatchObject({ asked: 'Why?', unread: false, cut: null, chat: { sessionId: 's1', turn: { status: 'idle' } } });
  expect(mockApi.chat).not.toHaveBeenCalled();
});

test('a second question waits until the first has its answer', async () => {
  mockStream.mockImplementation(() => new Promise(() => undefined));
  asks();
  await wait();
  expect(asks('And now?')).toBe(false);
  expect(words()).toEqual(['Why?', '']);
});

describe('a first question that is stopped before the server has said which conversation it is', () => {
  let tell!: Tell;
  let signal!: AbortSignal;
  beforeEach(async () => {
    mockApi.interrupt.mockResolvedValue({});
    mockStream.mockImplementation((_: unknown, to: Tell, stops: AbortSignal) => {
      [tell, signal] = [to, stops];
      return new Promise((resolve) => stops.addEventListener('abort', () => resolve({ completed: false })));
    });
    asks();
    await wait(1000);
    page.run(({ workspace, stopIn }) => stopIn(workspace.active().id));
    await wait(1000);
  });

  test('is stopped on the server as soon as that is known', async () => {
    expect(signal.aborted).toBe(false);
    expect(mockApi.interrupt).not.toHaveBeenCalled();
    expect(thread().chat.turn.status).toBe('stopping');
    page.run(() => tell({ event: 'session', data: { session_id: 's1', turn: 1 } }));
    await wait();
    expect(mockApi.interrupt).toHaveBeenCalledWith('s1');
    expect(thread().chat.sessionId).toBe('s1');
    await wait(5000);
    expect(thread().chat).toMatchObject({ turn: { status: 'idle' }, error: null, items: [{ text: 'Why?' }, { status: 'stopped' }] });
  });

  test('ends all the same when the server never says it', async () => {
    await wait(20_000);
    expect(signal.aborted).toBe(true);
    expect(mockApi.interrupt).not.toHaveBeenCalled();
    expect(thread().chat).toMatchObject({ turn: { status: 'idle' }, error: null, items: [{ text: 'Why?' }, { status: 'stopped' }] });
  });
});

test('an answer that comes while the player is elsewhere goes to its own thread', async () => {
  let tell!: Tell;
  let end!: (how: { completed: boolean }) => void;
  mockStream.mockImplementation((_: unknown, to: Tell) => {
    tell = to;
    return new Promise((resolve) => (end = resolve));
  });
  page.run(({ workspace, move }) => workspace.change((board) => move(board, 'e2e4', 0)));
  asks();
  await wait();
  const asked = thread().id;
  starts();
  const shown: BoardEvent = { id: 'e', kind: 'position', fen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1', orientation: 'white', caption: 'A rook', arrows: [], highlights: [], moves: [], prompt: null, answers: [], answer_kind: null };
  for (const event of [{ event: 'session', data: { session_id: 's1', turn: 1 } }, { event: 'board', data: shown }, text('Look.'), DONE] as const) tell(event);
  end({ completed: true });
  await wait();
  expect(thread().id).not.toBe(asked);
  expect(thread().boards[0]).toMatchObject({ show: null, trial: null });
  expect(page.run(({ workspace }) => workspace.thread(asked))).toMatchObject({ unread: true, boards: [{ show: { event: 'e' } }] });
  expect(page.run(({ toast }) => toast()?.text)).toBe('The coach has answered');
});

test('an answer that was cut off is read back once the server has finished it', async () => {
  mockStream.mockImplementation(answers([], false));
  mockApi.chat.mockResolvedValueOnce([turn({ status: 'running', events: [] })]).mockResolvedValueOnce([turn()]);
  asks();
  await wait();
  expect(thread().chat).toMatchObject({ error: null, turn: { status: 'running' } });
  await wait(3000);
  expect(thread().chat.turn.status).toBe('idle');
  expect(words()).toEqual(['Why?', 'Take the knight.']);
  expect(mockStream).toHaveBeenCalledTimes(1);
});

test('an answer that the server lost is said to be lost, and is neither announced nor asked after again', async () => {
  mockStream.mockImplementation(answers([], false));
  mockApi.chat.mockResolvedValue([turn({ status: 'failed', events: [] })]);
  asks();
  const asked = thread().id;
  starts();
  await wait(6000);
  const lost = () => page.run(({ workspace }) => workspace.thread(asked))!;
  expect(lost()).toMatchObject({ unread: false, cut: null, chat: { turn: { status: 'idle' }, error: { kind: 'failed', message: 'I lost my answer before it was whole. Ask me again.', retryOf: expect.any(String) } } });
  expect(page.run(({ toast }) => toast())).toBeNull();
  const read = mockApi.chat.mock.calls.length;
  page.run(({ readAll }) => readAll());
  await wait(6000);
  expect(mockApi.chat).toHaveBeenCalledTimes(read);
  expect(page.run(({ toast }) => toast())).toBeNull();
  mockStream.mockImplementation(answers([text('Because.'), DONE]));
  page.run(({ retryIn }) => retryIn(asked));
  await wait();
  expect(lost().chat).toMatchObject({ error: null, items: [{ text: 'Why?' }, { status: 'done' }] });
});

describe('a conversation that the server no longer has', () => {
  const gone = () => mockApi.chat.mockRejectedValue(page.run(({ ApiError }) => new ApiError('not_found', 'No such conversation.', 404)));
  const cutOff = async (question: string) => {
    mockStream.mockImplementation(answers([text('The')], false));
    asks(question);
    await wait(6000);
  };

  test('has nothing said of it when the question is the first one', async () => {
    gone();
    await cutOff('Why?');
    expect(words()).toEqual(['Why?']);
    expect(thread().chat).toMatchObject({ sessionId: null, error: { kind: 'dropped' } });
  });

  test('stays in sight, and what is new begins after it', async () => {
    mockStream.mockImplementation(answers([text('Take the knight.'), DONE]));
    asks();
    await wait();
    gone();
    await cutOff('And then?');
    expect(words()).toEqual(['Why?', 'Take the knight.', 'The coach no longer has the conversation above, so a new one starts here.', 'And then?']);
  });

  test('is said to be gone where its words were not on the page', async () => {
    mockStream.mockImplementation(answers([text('Take the knight.'), DONE]));
    asks();
    await wait(1000);
    page.close();
    const again = browser.open(load);
    mockApi.chat.mockRejectedValue(again.run(({ ApiError }) => new ApiError('not_found', 'No such conversation.', 404)));
    again.run(({ readAll }) => readAll());
    await wait(3000);
    expect(words(again)).toEqual(['The coach no longer has what was said here before.']);
  });
});

test('an answer that came here while the words of the thread could not be read is there once when they are read', async () => {
  mockStream.mockImplementation(answers([text('Take the knight.'), DONE]));
  asks();
  await wait(1000);
  page.close();
  const again = browser.open(load);
  mockApi.chat.mockRejectedValue(new Error('down'));
  mockStream.mockImplementation(answers([text('Then the bishop.'), DONE]));
  again.run(({ workspace, askIn }) => askIn(workspace.active().id, 'And then?'));
  await wait(1000);
  expect(words(again)).toEqual(['And then?', 'Then the bishop.']);
  mockApi.chat.mockResolvedValue([turn(), turn({ id: 2, message: 'And then?', events: [text('Then the bishop.')] })]);
  again.run(({ readAll }) => readAll());
  await wait(3000);
  expect(words(again)).toEqual(['Why?', 'Take the knight.', 'And then?', 'Then the bishop.']);
  expect(thread(again)).toMatchObject({ words: 'here', chat: { error: null } });
});

describe('the conversations the server has', () => {
  const known = (session_id: string, used_at: string) => ({ session_id, name: null, color: null, message: 'Why?', about: null, board: null, turns: 1, status: 'done', started_at: used_at, used_at });
  const newest = known('new', '2026-12-23T00:00:00Z');
  const older = known('old', '2026-12-01T00:00:00Z');
  const listed = () => page.run(({ workspace }) => workspace.get().known.map((chat) => chat.session_id));
  const reads = () => page.run(({ readKnown }) => void readKnown().catch(() => undefined));

  test('are all read, the first hundred at once and the older ones as they come', async () => {
    let arrive!: (page: object) => void;
    mockApi.chats.mockImplementation((before: string | null) => (before === null ? Promise.resolve({ chats: [newest], next: '41' }) : new Promise((resolve) => (arrive = resolve))));
    reads();
    await wait();
    expect(listed()).toEqual(['new']);
    expect(mockApi.chats).toHaveBeenLastCalledWith('41');
    arrive({ chats: [older], next: null });
    await wait();
    expect(listed()).toEqual(['new', 'old']);
    expect(mockApi.chats).toHaveBeenCalledTimes(2);
  });

  test('stay in the list while they are read again, and go when the server has them no more', async () => {
    mockApi.chats.mockImplementation(async (before: string | null) => (before === null ? { chats: [newest], next: '41' } : { chats: [older], next: null }));
    reads();
    await wait();
    let arrive!: (page: object) => void;
    mockApi.chats.mockImplementation((before: string | null) => (before === null ? Promise.resolve({ chats: [newest], next: '41' }) : new Promise((resolve) => (arrive = resolve))));
    reads();
    await wait();
    expect(listed()).toEqual(['new', 'old']);
    arrive({ chats: [], next: null });
    await wait();
    expect(listed()).toEqual(['new']);
  });

  test('are not asked for without end', async () => {
    mockApi.chats.mockResolvedValue({ chats: [], next: '41' });
    reads();
    await wait(1000);
    expect(mockApi.chats).toHaveBeenCalledTimes(10);
  });
});

test('a question that the server never got, or cannot say anything about, can be sent again', async () => {
  mockStream.mockImplementation(answers([], false));
  mockApi.chat.mockResolvedValueOnce([turn({ message: 'Something before that' })]).mockRejectedValueOnce(new Error('down'));
  for (const question of ['Why?', 'Why not?']) {
    asks(question);
    await wait();
    expect(thread().chat).toMatchObject({ turn: { status: 'idle' }, error: { kind: 'dropped', retryOf: expect.any(String) } });
  }
  mockStream.mockImplementation(answers([text('Because.'), DONE]));
  page.run(({ workspace, retryIn }) => retryIn(workspace.active().id));
  await wait();
  expect(words().slice(-2)).toEqual(['Why not?', 'Because.']);
  expect(thread().chat.error).toBeNull();
});

test('a question that reached nobody goes out once when the server is back, from the window it was asked in', async () => {
  const other = browser.open(load);
  mockStream.mockRejectedValue(page.run(({ ApiError }) => new ApiError('unavailable', 'Nobody there.', null)));
  asks();
  await wait(1000);
  expect(thread().chat).toMatchObject({ error: { kind: 'unreachable' }, items: [{ text: 'Why?' }] });
  mockStream.mockReset().mockImplementation(answers([text('Because.'), DONE]));
  for (const window of [other, page]) window.run(({ sendUnsent }) => sendUnsent());
  await wait();
  page.run(({ sendUnsent }) => sendUnsent());
  await wait();
  expect(mockStream).toHaveBeenCalledTimes(1);
  expect(words()).toEqual(['Why?', 'Because.']);
});

describe('a question that has no answer yet, when the player has gone on to another board of the thread', () => {
  const ROOK = '4k3/8/8/8/8/8/8/4K2R w K - 0 1';
  const D4 = 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq - 0 1';
  /** A position that the coach sets up on the player's own board. */
  const rook: ChatEvent = { event: 'board', data: { id: 'e', kind: 'position', place: 'here', fen: ROOK, orientation: 'white', caption: 'A rook', arrows: [], highlights: [], moves: [], prompt: null, answers: [], answer_kind: null } };
  const positions = (on = page) => on.run(({ workspace, shownFen }) => workspace.active().boards.map(shownFen));
  const goesTo = (at: number, on = page) => on.run(({ workspace, threads }) => workspace.update((space) => threads.showBoard(space, workspace.active().boards[at]!.id)));
  const asksAgain = (on = page) => on.run(({ workspace, retryIn }) => retryIn(workspace.active().id));
  const nobody = () => mockStream.mockRejectedValueOnce(page.run(({ ApiError }) => new ApiError('unavailable', 'Nobody there.', null)));
  beforeEach(() => {
    moving(page);
    page.run(({ workspace, threads, move, newId }) => {
      workspace.change((board) => move(board, 'e2e4', 0));
      const board = { ...workspace.onShow(), id: newId() };
      workspace.update((space) => threads.addBoard(space, space.active, { ...board, line: { ...board.line, moves: [], cursor: 0 } }));
      workspace.change((now) => move(now, 'd2d4', 0));
    });
    goesTo(0);
    mockStream.mockImplementation(answers([rook, text('Look.'), DONE]));
  });

  test.each([
    ['by itself when the server is back', () => page.run(({ sendUnsent }) => sendUnsent())],
    ['when it is asked again', () => asksAgain()],
  ])('goes out %s about the board it was asked at', async (_, again) => {
    nobody();
    asks();
    await wait(1000);
    goesTo(1);
    again();
    await wait(1000);
    expect(positions()).toEqual([ROOK, D4]);
    expect(page.run(({ workspace, shownFen }) => shownFen(workspace.onShow()))).toBe(D4);
  });

  test('goes out about the board on show when the one it was asked at is closed', async () => {
    nobody();
    asks();
    await wait(1000);
    page.run(({ workspace, threads }) => workspace.update((space) => threads.closeBoard(space, workspace.onShow().id)));
    asksAgain();
    await wait(1000);
    expect(positions()).toEqual([ROOK]);
  });

  test('goes out about the board it was asked at also from the next page, after an answer that failed', async () => {
    const broke: ChatEvent = { event: 'error', data: { code: 'internal', message: 'It broke.' } };
    mockStream.mockImplementationOnce(answers([broke]));
    asks();
    await wait(1000);
    page.close();
    const next = moving(browser.open(load));
    mockApi.chat.mockResolvedValue([turn({ status: 'failed', events: [broke] })]);
    next.run(({ readAll }) => readAll());
    await wait(3000);
    expect(thread(next).chat.error).toMatchObject({ kind: 'failed' });
    goesTo(1, next);
    asksAgain(next);
    await wait(1000);
    expect(positions(next)).toEqual([ROOK, D4]);
  });

  test('has what is read back of its answer on the board it was asked at, also when the stream broke before the first event', async () => {
    mockStream.mockResolvedValueOnce({ completed: false });
    mockApi.chats.mockResolvedValue({ chats: [{ session_id: 's9', message: 'Why?', started_at: new Date().toISOString(), used_at: new Date().toISOString() }] });
    mockApi.chat.mockResolvedValueOnce([turn({ status: 'running', events: [] })]).mockResolvedValue([turn({ events: [rook] })]);
    asks();
    await wait(1000);
    goesTo(1);
    await wait(6000);
    expect(positions()).toEqual([ROOK, D4]);
  });
});

describe('two windows', () => {
  test('an answer asked for in one is in the other when it is whole, and does its work there once', async () => {
    const other = browser.open(load);
    page.run(({ workspace, move }) => workspace.change((board) => move(board, 'e2e4', 0)));
    await wait(1000);
    other.run(({ workspace, threads }) => workspace.update((space) => threads.openThread(space, thread().id)));
    let end!: (how: { completed: boolean }) => void;
    let tell!: Tell;
    mockStream.mockImplementation((_: unknown, to: Tell) => {
      tell = to;
      to({ event: 'session', data: { session_id: 's1', turn: 1 } });
      return new Promise((resolve) => (end = resolve));
    });
    asks();
    await wait(1000);
    // The other window knows of the question, and turns its board while the answer comes.
    expect(thread(other)).toMatchObject({ cut: expect.any(String), words: 'kept' });
    other.run(({ workspace }) => workspace.change((board) => ({ ...board, orientation: 'black' })));
    await wait(1000);
    expect(thread().chat.turn.status).toBe('running');
    page.run(() => [text('Take the knight.'), DONE].forEach(tell));
    end({ completed: true });
    await wait(1000);
    expect(words()).toEqual(['Why?', 'Take the knight.']);
    expect(thread().boards[0]!.orientation).toBe('black');
    mockApi.chat.mockResolvedValue([turn()]);
    other.run(({ readAll }) => readAll());
    await wait(3000);
    expect(words(other)).toEqual(['Why?', 'Take the knight.']);
    expect(thread(other)).toMatchObject({ words: 'here', cut: null });
  });

  describe('that ask at once', () => {
    let other: Page;
    /** The questions as they reach the server, each with what sends its answer. */
    let sent: { readonly message: string; readonly session: string | null; readonly answer: () => void }[];
    beforeEach(async () => {
      other = browser.open(load);
      page.run(({ workspace, move }) => workspace.change((board) => move(board, 'e2e4', 0)));
      await wait(1000);
      other.run(({ workspace, threads }) => workspace.update((space) => threads.openThread(space, thread().id)));
      sent = [];
      const kept: ChatTurn[] = [];
      mockApi.chat.mockImplementation(async () => [...kept]);
      mockStream.mockImplementation(({ message, session_id: session }: { readonly message: string; readonly session_id: string | null }, tell: Tell) => {
        tell({ event: 'session', data: { session_id: 's1', turn: 1 } });
        return new Promise((resolve) => {
          const answer = () => {
            const events = [text(`On ${message}`)];
            kept.push(turn({ message, events }));
            [...events, DONE].forEach(tell);
            resolve({ completed: true });
          };
          sent.push({ message, session, answer });
        });
      });
    });
    const both = (question: string, second: string) => {
      asks(question);
      other.run(({ workspace, askIn }) => askIn(workspace.active().id, second));
    };
    /** Both windows look again, as they do when they are looked at. */
    const settle = async () => {
      await wait(4000);
      for (const window of [page, other]) window.run(({ readAll }) => readAll());
      await wait(4000);
    };

    test('both keep their question and its answer, in one conversation', async () => {
      both('A?', 'B?');
      await wait(1000);
      expect(sent.map((one) => one.message)).toEqual(['A?']);
      expect([words(), words(other)]).toEqual([['A?', ''], ['B?', '']]);
      sent[0]!.answer();
      await wait(1000);
      expect(sent[1]).toMatchObject({ message: 'B?', session: 's1' });
      expect(words(other)).toEqual(['A?', 'On A?', 'B?', '']);
      sent[1]!.answer();
      await settle();
      const whole = ['A?', 'On A?', 'B?', 'On B?'];
      expect([words(), words(other)]).toEqual([whole, whole]);
      expect(thread().chat).toMatchObject({ error: null, turn: { status: 'idle' }, sessionId: 's1' });
    });

    test('the one that waits can be stopped without stopping the other', async () => {
      both('A?', 'B?');
      await wait(1000);
      other.run(({ workspace, stopIn }) => stopIn(workspace.active().id));
      await wait();
      expect(thread(other).chat.turn.status).toBe('idle');
      expect(mockApi.interrupt).not.toHaveBeenCalled();
      sent[0]!.answer();
      await wait(1000);
      expect(sent).toHaveLength(1);
      expect(words()).toEqual(['A?', 'On A?']);
    });

    test('a window that is closed in the middle holds nobody up', async () => {
      both('A?', 'B?');
      await wait(1000);
      page.close();
      await wait(1000);
      expect(sent.map((one) => one.message)).toEqual(['A?', 'B?']);
    });
  });
});

test('a page that closed in the middle of an answer finds it again, also when it never heard the id', async () => {
  mockStream.mockImplementation(() => new Promise(() => undefined));
  asks();
  await wait(1000);
  page.close();
  const again = browser.open(load);
  mockApi.chats.mockResolvedValue({ chats: [{ session_id: 's9', message: 'Why?', started_at: new Date().toISOString(), used_at: new Date().toISOString() }] });
  mockApi.chat.mockResolvedValue([turn()]);
  again.run(({ readAll }) => readAll());
  await wait(3000);
  expect(words(again)).toEqual(['Why?', 'Take the knight.']);
  expect(thread(again).chat).toMatchObject({ sessionId: 's9', error: null });
});

describe('an answer that is read back goes on where it was left', () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const game = (place: PlayStart['place']): ChatEvent => ({ event: 'play', data: { id: 'p1', title: 'A game', fen: START, color: 'white', level: 4, goal: null, place, clock: null } });
  const rook = (id: string, caption: string): ChatEvent => ({
    event: 'board',
    data: { id, kind: 'position', place: 'second', fen: '4k3/8/8/8/8/8/8/4K2R w K - 0 1', orientation: 'white', caption, arrows: [], highlights: [], moves: [], prompt: null, answers: [], answer_kind: null },
  });
  const plays = (uci: string, on = page) => on.run(({ workspace, move }) => workspace.change((board) => move(board, uci, 0)));
  const onShow = (on = page) => on.run(({ workspace }) => workspace.onShow());
  const sans = (on = page) => onShow(on).line.moves.map((one) => one.san);
  const names = (on = page) => thread(on).boards.map((board) => board.name);
  /** The server has the whole answer, and this page reads it. */
  const comesBack = async (events: readonly ChatEvent[], set: Partial<ChatTurn> = {}, on = page) => {
    mockApi.chat.mockResolvedValue([turn({ events, ...set })]);
    on.run(({ readAll }) => readAll());
    await wait(6000);
    expect(thread(on)).toMatchObject({ cut: null, chat: { error: null, turn: { status: 'idle' } } });
  };
  /** Closes the page in the middle of an answer and opens it again. */
  const reload = async (events: readonly ChatEvent[]) => {
    mockStream.mockImplementation((_: unknown, tell: Tell) => {
      tell({ event: 'session', data: { session_id: 's1', turn: 1 } });
      events.forEach(tell);
      return new Promise(() => undefined);
    });
    asks();
    await wait(1000);
    page.close();
    return moving(browser.open(load));
  };
  beforeEach(() => void moving(page));

  test('and leaves a game alone that the player has begun since its stream broke', async () => {
    mockStream.mockImplementation(answers([game('here'), text('Your ')], false));
    mockApi.chat.mockResolvedValue([turn({ status: 'running', events: [] })]);
    asks();
    await wait();
    expect(onShow()).toMatchObject({ opponent: 4, subject: { game: 'p1' } });
    plays('e2e4');
    await comesBack([game('here'), text('Your move.')]);
    expect(sans()).toEqual(['e4']);
    expect(words()).toEqual(['Why?', 'Your move.']);
  });

  test('and shows what is new on the second board it has made already', async () => {
    plays('e2e4');
    mockStream.mockImplementation(answers([rook('one', 'A rook'), text('Look')], false));
    mockApi.chat.mockResolvedValue([turn({ status: 'running', events: [] })]);
    asks();
    await wait();
    expect(names()).toEqual([null, 'A rook']);
    // The two are to be seen together, and the new one is the one that is meant.
    expect(thread().pair).toEqual(thread().boards.map((board) => board.id));
    expect(onShow().name).toBe('A rook');
    await comesBack([rook('one', 'A rook'), text('Look here.'), rook('two', 'And again')]);
    expect(names()).toEqual([null, 'And again']);
    expect(onShow().show).toMatchObject({ event: 'two' });
  });

  test('and a second board that a line was laid on keeps the line when it has been shown', async () => {
    const line = rook('one', '1.Rh8+ wins a tempo') as Extract<ChatEvent, { event: 'board' }>;
    const step = (uci: string, san: string) => ({ uci, san, note: null }) as BoardEvent['moves'][number];
    const moves = [step('h1h8', 'Rh8+'), step('e8d7', 'Kd7')];
    mockStream.mockImplementation(answers([{ ...line, data: { ...line.data, kind: 'line', moves } }, text('Look.')]));
    asks();
    await wait();
    page.run(({ workspace, endShow }) => workspace.change(endShow));
    // Where the demonstration ended, and not the position before it under a name that speaks of the move.
    expect(onShow()).toMatchObject({ name: '1.Rh8+ wins a tempo', show: null });
    expect(sans()).toEqual(['Rh8+', 'Kd7']);
    expect(page.run(({ shownFen }) => shownFen(onShow()))).toBe('7R/3k4/8/8/8/8/8/4K3 w - - 2 2');
  });

  describe('and lines that are to be compared', () => {
    const line = (id: string, place: BoardEvent['place'], caption: string, fen: string, moves: readonly string[]): ChatEvent => {
      const event = rook(id, caption) as Extract<ChatEvent, { event: 'board' }>;
      return { ...event, data: { ...event.data, kind: 'line', place, fen, moves: moves.map((uci) => ({ uci, san: uci, note: null }) as BoardEvent['moves'][number]) } };
    };
    const says = async (...events: readonly ChatEvent[]) => {
      mockStream.mockImplementation(answers([...events, text('Look.'), DONE]));
      asks();
      await wait();
    };

    test('lie beside each other once, also when they are asked for twice', async () => {
      plays('c2c4');
      await says(line('one', 'second', '1.e4 e5', START, ['e2e4', 'e7e5']));
      const [first, second] = thread().boards.map((board) => board.id);
      page.run(({ workspace, endShow }) => workspace.change(endShow));
      plays('g1f3');
      await says(line('two', 'second', "The king's pawn", START, ['e2e4', 'e7e5']));
      expect(thread().boards.map((board) => board.id)).toEqual([first, second]);
      expect(thread()).toMatchObject({ pair: [first, second], active: second });
      // It goes through the line again, and what the player played on after it is still there.
      expect(onShow()).toMatchObject({ show: { event: 'two', playing: true } });
      expect(onShow().line.moves.map((one) => one.uci)).toEqual(['e2e4', 'e7e5', 'g1f3']);
      // Another line is another board, beside the one that both are from.
      await says(line('three', 'second', '1.d4', START, ['d2d4']));
      expect(thread().boards).toHaveLength(3);
    });

    test('are not shown on two boards at the same time: the first comes to rest where its line leaves what was played', async () => {
      plays('e2e4');
      await says(line('one', 'over', 'The game', START, ['e2e4', 'e7e5']), line('two', 'second', '1.d4', START, ['d2d4', 'd7d5']));
      const [first, second] = thread().boards;
      expect(first).toMatchObject({ show: null, trial: null, line: { cursor: 1 } });
      expect(second!.show).toMatchObject({ event: 'two', playing: true });
    });
  });

  test('and a second board with a position of the first is seen from the same side, whichever side the coach names', async () => {
    plays('e2e4');
    page.run(({ workspace }) => workspace.change((board) => ({ ...board, side: 'black', orientation: 'black' })));
    const fen = page.run(({ shownFen }) => shownFen(onShow()));
    const from = (id: string, set: Partial<BoardEvent>) => {
      const event = rook(id, id) as Extract<ChatEvent, { event: 'board' }>;
      return { ...event, data: { ...event.data, ...set } };
    };
    mockStream.mockImplementation(answers([from('one', { fen }), text('Look.')]));
    asks();
    await wait();
    expect(onShow()).toMatchObject({ name: 'one', side: 'black', orientation: 'black' });
    // Another position is seen as the coach has it.
    starts();
    plays('e2e4');
    page.run(({ workspace }) => workspace.change((board) => ({ ...board, side: 'black', orientation: 'black' })));
    mockStream.mockImplementation(answers([from('two', {}), text('Look.')]));
    asks();
    await wait();
    expect(onShow()).toMatchObject({ name: 'two', side: 'white', orientation: 'white' });
  });

  test('also after a reload, with every board once', async () => {
    plays('d2d4');
    const again = await reload([text('A game.'), rook('one', 'A rook')]);
    expect(names(again)).toEqual([null, 'A rook']);
    await comesBack([text('A game. And a rook.'), rook('one', 'A rook'), game('second')], {}, again);
    expect(names(again)).toEqual([null, 'A rook', null]);
    expect(onShow(again).subject).toMatchObject({ game: 'p1' });
  });

  test('also when the page is closed again while the answer is waited for', async () => {
    plays('d2d4');
    const second = await reload([rook('one', 'A rook')]);
    mockApi.chat.mockResolvedValue([turn({ status: 'running', events: [] })]);
    second.run(({ readAll }) => readAll());
    await wait(1000);
    second.close();
    const third = moving(browser.open(load));
    await comesBack([rook('one', 'A rook')], {}, third);
    expect(names(third)).toEqual([null, 'A rook']);
  });

  test('and does all of it, once, when the stream broke before the first event', async () => {
    plays('e2e4');
    // The answer before had as much on the board.
    mockStream.mockImplementation(answers([rook('one', 'A rook'), DONE]));
    asks('And a rook?');
    await wait(100_000);
    mockStream.mockResolvedValue({ completed: false });
    mockApi.chat.mockResolvedValue([turn({ message: 'And a rook?', events: [rook('one', 'A rook')] }), turn({ id: 2, events: [game('second')] })]);
    asks();
    await wait(6000);
    expect(thread().boards.map(({ subject }) => (subject.kind === 'play' ? subject.game : null))).toEqual([null, null, 'p1']);
    plays('e2e4');
    page.run(({ readAll }) => readAll());
    await wait(6000);
    expect(thread().boards).toHaveLength(3);
    expect(sans()).toEqual(['e4']);
  });

  test('and does all of it when the page never heard that it had begun', async () => {
    plays('e2e4');
    mockStream.mockImplementation(() => new Promise(() => undefined));
    asks();
    await wait(1000);
    page.close();
    const again = moving(browser.open(load));
    mockApi.chats.mockResolvedValue({ chats: [{ session_id: 's9', message: 'Why?', started_at: new Date().toISOString(), used_at: new Date().toISOString() }] });
    await comesBack([rook('one', 'A rook')], {}, again);
    expect(names(again)).toEqual([null, 'A rook']);
  });
});

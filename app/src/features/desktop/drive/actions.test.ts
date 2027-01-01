/** Deleting and naming a thread, while the coach answers or the server is away. */
import { FakeBrowser, type FakeWindow } from '../../../../dev/fake-browser';

import type * as ClientModule from '@/api/client';
import type * as SiteModule from '@/api/site';
import type { ChatEvent, ChatSummary, ChatTurn, KeepGame, Puzzle, PuzzleSet } from '@/api/types';
import { EMPTY_PROGRESS } from '@/features/puzzle/setProgress';

import fixtures from '../../../../dev/fixtures/puzzles.json';

import type * as ToastModule from '../toast';
import type * as TurnsModule from '../coach/turns';
import { courseOfPlay } from '../board/slots';
import { scoreFor } from '../format';
import { gamesHere } from '../library/games/here';
import type { Board } from '../store/model';
import { move } from '../store/moves';
import { engineMove, gameFrom, playFen, resign } from '../store/play';
import { actOnPuzzle, playOn, setBoard, setLoaded } from '../store/subjects';
import type * as WorkspaceModule from '../store/workspace';
import type * as ActionsModule from './actions';

type Tell = (event: ChatEvent) => void;
const mockStream = jest.fn();
const mockApi = {
  chat: jest.fn(),
  chats: jest.fn(),
  changeChat: jest.fn(),
  interrupt: jest.fn(),
  jobs: jest.fn(),
  deleteChat: jest.fn(),
  restoreChat: jest.fn(),
  makeTrainingSet: jest.fn(),
  startWalk: jest.fn(),
  keepGame: jest.fn(),
  keepPracticeGame: jest.fn(),
};
jest.mock('@/api/client', () => ({ ...jest.requireActual<object>('@/api/client'), streamChat: (...args: unknown[]) => mockStream(...args) as unknown, api: mockApi }));
jest.mock('../engine/engine', () => ({ engine: { play: jest.fn(), look: jest.fn(), rest: jest.fn() }, useEngine: jest.fn() }));

const load = () => ({
  ...jest.requireActual<typeof SiteModule>('@/api/site'),
  ...jest.requireActual<typeof WorkspaceModule>('../store/workspace'),
  ...jest.requireActual<typeof TurnsModule>('../coach/turns'),
  ...jest.requireActual<typeof ActionsModule>('./actions'),
  ApiError: jest.requireMock<typeof ClientModule>('@/api/client').ApiError,
  toast: jest.requireActual<typeof ToastModule>('../toast').toastNow,
});
type Page = FakeWindow<ReturnType<typeof load>>;

const NOW = '2026-12-24T00:00:00Z';
const text = (words: string): ChatEvent => ({ event: 'text_delta', data: { text: words } });
const DONE: ChatEvent = { event: 'done', data: {} };
const turn = (set: Partial<ChatTurn> = {}): ChatTurn => ({ id: 1, message: 'Why?', board: null, status: 'done', events: [text('Take the knight.')], created_at: NOW, heard: null, ...set });
const known = (set: Partial<ChatSummary> = {}): ChatSummary => ({ session_id: 's1', name: null, color: null, message: 'Why?', about: null, board: null, turns: 1, status: 'done', started_at: NOW, used_at: NOW, ...set });

let browser: FakeBrowser;
let page: Page;
beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse(NOW) });
  jest.resetAllMocks();
  for (const one of [mockApi.changeChat, mockApi.interrupt, mockApi.deleteChat, mockApi.restoreChat, mockApi.keepPracticeGame]) one.mockResolvedValue({});
  mockApi.jobs.mockResolvedValue([]);
  mockApi.chats.mockResolvedValue({ chats: [] });
  mockStream.mockImplementation(async (_: unknown, tell: Tell) => {
    tell({ event: 'session', data: { session_id: 's1', turn: 1 } });
    [text('Take the knight.'), DONE].forEach(tell);
    return { completed: true };
  });
  browser = new FakeBrowser();
  page = browser.open(load);
});
afterEach(() => {
  browser.end();
  jest.useRealTimers();
});

const wait = (ms = 100) => jest.advanceTimersByTimeAsync(ms);
const thread = (on = page) => on.run(({ workspace }) => workspace.active());
const asks = (words = 'Why?') => page.run(({ askIn }) => askIn(thread().id, words));
const toast = () => page.run((app) => app.toast())!;
const words = () => thread().chat.items.map((item) => (item.kind === 'assistant' ? item.parts.map((part) => (part.kind === 'text' ? part.text : part.kind)).join('') : item.text));

describe('an answer that cannot be begun', () => {
  const puzzles = { label: 'Give me a few puzzles', message: 'Give me a few puzzles.', detail: null, start: null, begins: { kind: 'puzzles', request: { count: 5 } } } as const;
  const game = { label: 'Play a game with me', message: 'Play a game with me.', detail: null, start: null, begins: { kind: 'play', opponent: 1 } } as const;
  const press = async (code: 'bad_request' | 'unavailable', message: string) => {
    mockApi.makeTrainingSet.mockRejectedValue(page.run(({ ApiError }) => new ApiError(code, message, null)));
    page.run(({ workspace, choose }) => {
      workspace.changeThread((now) => ({ ...now, choices: { prompt: null, options: [puzzles, game] } }));
      choose(puzzles);
    });
    await wait();
  };
  const offered = () => thread().choices?.options.map(({ label }) => label);

  it('is answered by the coach, who offers what is left', async () => {
    await press('bad_request', 'The puzzle library is not on this computer.');
    expect(words()).toEqual(['Give me a few puzzles.', 'The puzzle library is not on this computer.']);
    expect(offered()).toEqual(['Play a game with me']);
  });

  it('is answered the same way when it is a lesson', async () => {
    mockApi.startWalk.mockRejectedValue(page.run(({ ApiError }) => new ApiError('unavailable', 'The opening book is not here yet.', 503)));
    const lesson = { label: 'Teach me an opening', message: 'Teach me an opening.', detail: null, start: { opening: 'Vienna Game', how: 'together' } } as const;
    page.run(({ workspace, choose }) => {
      workspace.changeThread((now) => ({ ...now, choices: { prompt: null, options: [lesson, game] } }));
      choose(lesson);
    });
    await wait();
    expect(words()).toEqual(['Teach me an opening.', 'The opening book is not here yet.']);
    expect(offered()).toEqual(['Teach me an opening', 'Play a game with me']);
  });

  it('is offered again when it may work the next time', async () => {
    await press('unavailable', 'ChessBrain does not answer.');
    expect(words().at(-1)).toBe('ChessBrain does not answer.');
    expect(offered()).toEqual(['Give me a few puzzles', 'Play a game with me']);
  });
});

test('a move that was lined up is made on its own board, and the player stays at the one beside it', () => {
  page.run(({ playOnBoard, addBoard, workspace }) => {
    workspace.change((board) => ({ ...board, opponent: null }));
    playOnBoard('e2e4');
    addBoard('start');
  });
  const [first, second] = thread().boards.map((board) => board.id) as [string, string];
  page.run(({ playOnBoard }) => playOnBoard('c7c5', first));
  const moves = () => thread().boards.map((board) => board.line.moves.map((move) => move.san));
  expect(moves()).toEqual([['e4', 'c5'], []]);
  expect(thread().active).toBe(second);
  page.run(({ playOnBoard }) => playOnBoard('d2d4'));
  expect(moves()).toEqual([['e4', 'c5'], ['d4']]);
});

test('a board that was closed hangs again where it hung, and is on show only if it was', () => {
  page.run(({ playOnBoard, addBoard }) => {
    for (const uci of ['e2e4', 'd2d4', 'c2c4']) {
      if (uci !== 'e2e4') addBoard('start');
      playOnBoard(uci);
    }
  });
  const ids = () => thread().boards.map((board) => board.id);
  const [first, second, third] = ids() as [string, string, string];
  for (const [gone, on] of [[second, first], [third, third]] as const) {
    page.run(({ showBoard, closeBoard }) => {
      showBoard(on);
      closeBoard(gone);
    });
    expect(ids()).not.toContain(gone);
    page.run(() => toast().action!.run());
    expect(ids()).toEqual([first, second, third]);
    expect(thread().active).toBe(on);
  }
});

describe('a thread that is deleted while the coach answers', () => {
  let id: string;
  let tell!: Tell;
  let end!: (how: { completed: boolean }) => void;
  let signal!: AbortSignal;
  beforeEach(async () => {
    mockStream.mockImplementation((_: unknown, to: Tell, stops: AbortSignal) => {
      [tell, signal] = [to, stops];
      to({ event: 'session', data: { session_id: 's1', turn: 1 } });
      return new Promise((resolve) => (end = resolve));
    });
    asks();
    await wait(2000);
    id = thread().id;
    page.run(({ deleteThread }) => {
      tell(text('Because '));
      deleteThread(id);
    });
  });
  const undo = () => page.run(() => toast().action!.run());

  test('comes back with the answer as far as it got, and can be asked on in', async () => {
    page.run(() => tell(DONE));
    end({ completed: true });
    await wait();
    // It cannot be read before the server has brought it back.
    let back!: () => void;
    mockApi.restoreChat.mockReturnValue(new Promise((resolve) => (back = () => resolve({}))));
    mockApi.chat.mockResolvedValue([turn({ status: 'stopped', events: [text('Because ')] })]);
    undo();
    expect(thread()).toMatchObject({ id, words: 'kept', chat: { turn: { status: 'idle' } } });
    page.run(({ readAll }) => readAll());
    await wait();
    expect(mockApi.chat).not.toHaveBeenCalled();
    back();
    await wait(2000);
    expect(words()).toEqual(['Why?', 'Because ']);
    expect(thread()).toMatchObject({ words: 'here', cut: null, chat: { error: null, items: [{}, { status: 'stopped' }] } });
    expect(asks('And now?')).toBe(true);
  });

  test('does nothing more of the answer until it is read again', async () => {
    const watch: ChatEvent = { event: 'watch', data: { on: true } };
    page.run(() => tell({ event: 'tool_start', data: { id: 't', name: 'watch_solving', label: 'Watching' } }));
    expect(signal.aborted).toBe(true);
    undo();
    expect(thread().watch.asked).toBe(false);
    end({ completed: false });
    mockApi.chat.mockResolvedValue([turn({ status: 'stopped', events: [text('Because '), { event: 'tool_start', data: { id: 't', name: 'watch_solving', label: 'Watching' } }, watch] })]);
    await wait(2000);
    expect(thread().watch.asked).toBe(true);
    expect(thread()).toMatchObject({ words: 'here', chat: { turn: { status: 'idle' } } });
  });
});

describe('a thread that the server cannot delete or bring back', () => {
  const away = () => page.run(({ ApiError }) => new ApiError('unavailable', 'Nobody there.', null));
  const listed = () => page.run(({ workspace }) => workspace.get().known.map((chat) => chat.session_id));
  const here = (id: string) => page.run(({ workspace }) => workspace.thread(id) !== null);
  const deletes = (id: string) => page.run(({ deleteThread }) => deleteThread(id));
  let id: string;
  beforeEach(async () => {
    asks();
    await wait();
    id = thread().id;
    mockApi.chats.mockResolvedValue({ chats: [known(), known({ session_id: 's2' })] });
    await page.run(({ readKnown }) => readKnown());
  });

  test('is back in the list when it was not deleted, with a word about it', async () => {
    mockApi.deleteChat.mockRejectedValue(away());
    deletes(id);
    expect(here(id)).toBe(false);
    await wait();
    expect(thread().id).toBe(id);
    expect(listed()).toContain('s1');
    expect(toast()).toMatchObject({ tone: 'error', text: 'Not deleted. Nobody there.', action: null });
  });

  test('is gone again when it was deleted and Undo could not bring it back, with a word about it', async () => {
    deletes(id);
    await wait();
    expect(toast().text).toBe('Deleted.');
    mockApi.restoreChat.mockRejectedValue(away());
    page.run(() => toast().action!.run());
    expect(thread().id).toBe(id);
    await wait();
    expect(here(id)).toBe(false);
    expect(listed()).toEqual(['s2']);
    expect(toast()).toMatchObject({ tone: 'error', text: 'Not brought back. Nobody there.' });
  });

  const lost = () => page.run(({ ApiError }) => new ApiError('not_found', 'There is no such conversation.', 404));

  test('is deleted when the server no longer has its conversation, and then there is nothing to undo', async () => {
    mockApi.deleteChat.mockRejectedValue(lost());
    deletes(id);
    expect(toast()).toMatchObject({ text: 'Deleted.', action: { label: 'Undo' } });
    await wait();
    expect(here(id)).toBe(false);
    expect(listed()).toEqual(['s2']);
    expect(toast()).toMatchObject({ text: 'Deleted.', tone: 'plain', action: null });
    deletes('s2');
    await wait();
    expect(listed()).toEqual([]);
    expect(toast()).toMatchObject({ text: 'Deleted.', tone: 'plain', action: null });
    expect(mockApi.restoreChat).not.toHaveBeenCalled();
  });

  test('goes again, with a word, when Undo was pressed before the server said that it no longer has it', async () => {
    let says!: (error: unknown) => void;
    mockApi.deleteChat.mockReturnValue(new Promise((_, reject) => (says = reject)));
    deletes('s2');
    page.run(() => toast().action!.run());
    expect(listed().toSorted()).toEqual(['s1', 's2']);
    says(lost());
    await wait();
    expect(listed()).toEqual(['s1']);
    expect(toast()).toMatchObject({ tone: 'error', text: 'Not brought back. There is no such conversation.' });
    expect(mockApi.restoreChat).not.toHaveBeenCalled();
  });

  test('is not brought back by an Undo from before it was deleted once more, and the newer Undo still does', async () => {
    const answers: (() => void)[] = [];
    mockApi.deleteChat.mockImplementation(() => new Promise((resolve) => answers.push(() => resolve({}))));
    deletes('s2');
    page.run(() => toast().action!.run());
    deletes('s2');
    // Both requests are out before the server answers the first.
    await wait();
    expect(answers).toHaveLength(2);
    for (const answer of answers) answer();
    await wait();
    expect(mockApi.restoreChat).not.toHaveBeenCalled();
    expect(listed()).toEqual(['s1']);
    page.run(() => toast().action!.run());
    await wait();
    expect(mockApi.restoreChat).toHaveBeenCalledTimes(1);
    expect(listed().toSorted()).toEqual(['s1', 's2']);
  });

  test('is the same for a conversation that only the server has', async () => {
    mockApi.deleteChat.mockRejectedValueOnce(away());
    deletes('s2');
    expect(listed()).toEqual(['s1']);
    await wait();
    expect(listed().toSorted()).toEqual(['s1', 's2']);
    expect(toast()).toMatchObject({ tone: 'error', text: 'Not deleted. Nobody there.' });
    deletes('s2');
    await wait();
    mockApi.restoreChat.mockRejectedValue(away());
    page.run(() => toast().action!.run());
    expect(listed().toSorted()).toEqual(['s1', 's2']);
    await wait();
    expect(listed()).toEqual(['s1']);
    expect(toast()).toMatchObject({ tone: 'error', text: 'Not brought back. Nobody there.' });
  });

  test('is brought back only after the server has deleted it', async () => {
    let deleted!: () => void;
    mockApi.deleteChat.mockReturnValue(new Promise((resolve) => (deleted = () => resolve({}))));
    deletes(id);
    page.run(() => toast().action!.run());
    await wait();
    expect(mockApi.restoreChat).not.toHaveBeenCalled();
    deleted();
    await wait();
    expect(mockApi.restoreChat).toHaveBeenCalledWith('s1');
    expect(thread().id).toBe(id);
  });
});

test('a thread that is deleted before the server has said which conversation it is, is deleted there once that is known', async () => {
  let tell!: Tell;
  mockStream.mockImplementation((_: unknown, to: Tell, stops: AbortSignal) => {
    tell = to;
    return new Promise((resolve) => stops.addEventListener('abort', () => resolve({ completed: false })));
  });
  asks();
  await wait(2000);
  const id = thread().id;
  page.run(({ deleteThread }) => deleteThread(id));
  await wait();
  expect(mockApi.deleteChat).not.toHaveBeenCalled();
  page.run(() => tell({ event: 'session', data: { session_id: 's1', turn: 1 } }));
  await wait();
  expect(mockApi.deleteChat).toHaveBeenCalledWith('s1');
  page.run(() => toast().action!.run());
  await wait();
  expect(mockApi.restoreChat).toHaveBeenCalledWith('s1');
  expect(thread().id).toBe(id);
});

describe('a name given while the server is away', () => {
  const away = () => mockApi.changeChat.mockRejectedValue(page.run(({ ApiError }) => new ApiError('unavailable', 'Nobody there.', null)));
  const lists = (set: Partial<ChatSummary>, on = page) => {
    mockApi.chats.mockResolvedValue({ chats: [known(set)] });
    return on.run(({ readKnown }) => readKnown());
  };

  test('stays, and goes to the server when that is back, also after a reload', async () => {
    asks();
    await wait();
    await lists({ name: 'Forks' });
    expect(thread().name).toBe('Forks');
    away();
    page.run(({ renameThread }) => renameThread(thread().id, 'Knight forks'));
    await wait(1000);
    await lists({ name: 'Forks' });
    expect(thread().name).toBe('Knight forks');
    page.close();
    const again = browser.open(load);
    mockApi.changeChat.mockReset().mockResolvedValue({});
    await lists({ name: 'Forks' }, again);
    expect(thread(again).name).toBe('Knight forks');
    expect(mockApi.changeChat).toHaveBeenCalledWith('s1', { name: 'Knight forks', color: thread(again).color });
    await wait();
    // From then on what is given somewhere else counts again.
    await lists({ name: 'On the phone' }, again);
    expect(thread(again).name).toBe('On the phone');
    expect(mockApi.changeChat).toHaveBeenCalledTimes(1);
  });

  test('to a conversation that only the server has goes back to what it was, and says so', async () => {
    await lists({ name: 'Forks' });
    away();
    page.run(({ renameThread }) => renameThread('s1', 'Knight forks'));
    const name = () => page.run(({ workspace }) => workspace.get().known[0]!.name);
    expect(name()).toBe('Knight forks');
    await wait();
    expect(name()).toBe('Forks');
    expect(toast()).toMatchObject({ tone: 'error', text: 'Nobody there.' });
  });
});

test('a question marks what is drawn as asked about, and the next drawing is not', async () => {
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  const strokes = [{ from: 'f1', to: 'b5', tone: 'neutral' }] as const;
  page.run(({ workspace }) => workspace.change((board) => ({ ...board, subject: { ...board.subject }, line: { ...board.line, start: fen, moves: [], cursor: 0 }, drawn: { fen, strokes } })));
  const drawn = () => page.run(({ workspace }) => workspace.onShow().drawn);
  asks('What about this move?');
  await wait();
  expect(drawn()).toEqual({ fen, strokes, asked: true });
  expect(thread().chat.items[0]).toMatchObject({ board: { drawn: { arrows: [{ from: 'f1', to: 'b5' }], squares: [], crosses: [] } } });
  page.run(({ draw }) => draw({ fen, strokes: [{ from: 'd2', to: 'd4', tone: 'neutral' }] }));
  expect(drawn()!.asked).toBeUndefined();
  page.run(({ rubOut }) => rubOut());
  expect(drawn()).toBeNull();
});

describe('a game that goes on from a good move in a puzzle', () => {
  const [puzzle, next] = ['mine:143211223344:21:missed_chance', 'lichess:01K7p'].map((id) => (fixtures as unknown as Puzzle[]).find((one) => one.id === id)!) as [Puzzle, Puzzle];
  const set = { id: 's1', title: '', count: 2, attempted: 0, puzzles: [puzzle, next] } as unknown as PuzzleSet;
  const tried = move(actOnPuzzle(setLoaded(setBoard('p', 's1'), set, EMPTY_PROGRESS, 0), { type: 'lead_in_played', now: 0 }), 'd5f6', 0);
  const good = actOnPuzzle(actOnPuzzle(tried, { type: 'weighed', chances: { before: 50, best: 85, after: 60 }, reply: 'g7f6', now: 1 }), { type: 'keep', now: 2 });
  const began = playOn(good, 'game1');
  const after = playFen(began);
  const going = move(engineMove(began, after, 'g7f6', 3), 'f3h4', 5);
  const over = resign(going);
  const show = (board: Board) => page.run(({ workspace }) => workspace.change((now) => ({ ...board, id: now.id })));
  const sent = () => (mockApi.keepGame.mock.calls[0] as [KeepGame])[0].pgn;
  const moves = () => thread().boards.map(({ line }) => line.moves.map(({ san }) => san).join(' '));
  /** Another game has begun on its board, and it is looked at where it hangs now. */
  const hangs = () => {
    show(over);
    page.run(({ playAgain }) => playAgain());
    expect(moves()).toEqual(['Nxf6+', 'Nxf6+ gxf6 Nh4']);
    page.run(({ showBoard }) => showBoard(thread().boards[1]!.id));
  };
  beforeEach(() => {
    mockApi.keepGame.mockResolvedValue({ id: 'k1', job: { id: 'j1', kind: 'game', game_id: 'k1', status: 'done', step: null, done: 1, total: 1, error: null, ready: 1, created_at: NOW, updated_at: NOW } });
  });

  test('is gone through from after that move', async () => {
    // With nothing played since, there is nothing to look at.
    show(resign(began));
    await page.run(({ goThroughIt }) => goThroughIt());
    expect(mockApi.keepGame).not.toHaveBeenCalled();

    show(over);
    await page.run(({ goThroughIt }) => goThroughIt());
    expect(sent()).toContain(`[FEN "${after}"]`);
    expect(sent()).toMatch(/\n\d+\. \.\.\. gxf6 \d+\. Nh4 0-1$/);
    const [game, review] = thread().boards;
    expect(review!.line).toMatchObject({ start: after, moves: [{ san: 'gxf6' }, { san: 'Nh4' }] });
    expect(game!.line).toMatchObject({ start: puzzle.fen, cursor: 1, moves: [{ san: 'Nxf6+' }, { san: 'gxf6' }, { san: 'Nh4' }] });
  });

  test('is gone through from there also where it hangs beside the next one', async () => {
    hangs();
    await page.run(({ goThroughIt }) => goThroughIt());
    expect(sent()).toContain(`[FEN "${after}"]`);
    expect(thread().boards[1]!.line.cursor).toBe(1);
  });

  test('begins with that move again where it hangs, and it cannot be taken back there', () => {
    hangs();
    page.run(({ playAgain }) => playAgain());
    expect(moves()).toEqual(['Nxf6+', 'Nxf6+ gxf6 Nh4', 'Nxf6+']);
    page.run(({ showBoard, takeBack }) => {
      showBoard(thread().boards[1]!.id);
      takeBack();
      takeBack();
    });
    expect(moves()).toEqual(['Nxf6+', 'Nxf6+ gxf6', 'Nxf6+']);
  });

  test.each([
    ['before its end', going, []],
    ['when it is over', over, [3]],
  ] as const)('stays in its thread when the next puzzle takes its board, %s, and Undo puts it back there', (_, game, listed) => {
    const inGames = () => gamesHere(page.run(({ workspace }) => workspace.get().threads)).map(({ board }) => board.line.moves.length);
    show(game);
    page.run(({ nextPuzzle }) => nextPuzzle());
    const [first, kept] = thread().boards;
    expect(thread().boards).toHaveLength(2);
    expect([first!.subject.kind, moves()[1], thread().active]).toEqual(['puzzles', 'Nxf6+ gxf6 Nh4', first!.id]);
    expect(kept!.subject).toMatchObject({ kind: 'play', game: 'game1', resigned: game === over });
    expect(inGames()).toEqual(listed);
    expect(toast()).toMatchObject({ text: 'You left your game.', action: { label: 'Undo' } });

    toast().action!.run();
    expect(moves()).toEqual(['Nxf6+ gxf6 Nh4']);
    expect(thread().boards[0]).toMatchObject({ id: first!.id, subject: { kind: 'play', game: 'game1', resigned: game === over, after: { id: 's1' } } });
    expect(inGames()).toEqual(listed);
  });

  test('leaves nothing behind when nothing was played in it', () => {
    show(began);
    page.run(({ nextPuzzle }) => nextPuzzle());
    expect(thread().boards.map(({ subject }) => subject.kind)).toEqual(['puzzles']);
    expect(page.run((app) => app.toast())).toBeNull();
  });

  test('has no mark on its graph for that move, on its own board and where it hangs', () => {
    hangs();
    const course = (board: Board) => courseOfPlay(board, [60, 60, 60].map(scoreFor), scoreFor(85));
    expect([over, thread().boards[1]!].map((board) => course(board).moments)).toEqual([[], []]);
  });
});

describe('a game against Stockfish that is over', () => {
  const played = (board: Board, moves: readonly string[]) => moves.reduce((now, uci, at) => (at % 2 === 0 ? move(now, uci, at) : engineMove(now, playFen(now), uci, at)), board);
  const over = (moves = ['e2e4', 'e7e5', 'g1f3']) => resign(played(gameFrom('p', { color: 'white', level: 3 }), moves));
  const put = (board: Board) => page.run(({ workspace }) => workspace.change((now) => ({ ...board, id: now.id })));
  const again = (on = page) => on.run(({ playAgain }) => playAgain());
  const boards = (on = page) => thread(on).boards.map(({ line }) => line.moves.map(({ san }) => san).join(' '));
  const listed = (on = page) => gamesHere(on.run(({ workspace }) => workspace.get().threads)).map(({ board }) => board.line.moves.length);
  /** What `keepGame` answers: the review is there at once. */
  const kept = (id: string) => ({ id, job: { id: 'j1', kind: 'game', game_id: id, status: 'done', step: null, done: 1, total: 1, error: null, ready: 1, created_at: NOW, updated_at: NOW } });

  test('stays in its thread and under Games when another one begins on its board', () => {
    put(over());
    again();
    expect(boards()).toEqual(['e4 e5 Nf3', '']);
    expect(thread().active).toBe(thread().boards[1]!.id);
    expect(listed()).toEqual([3]);
    // A second press has nothing more to keep.
    again();
    expect(boards()).toEqual(['e4 e5 Nf3', '']);
  });

  test('is there after a reload and in another window, each of them once', () => {
    put(over());
    again();
    page.run(({ workspace }) => workspace.change((now) => resign(played(now, ['d2d4', 'd7d5']))));
    again();
    jest.runOnlyPendingTimers();
    expect(boards(browser.open(load))).toEqual(['e4 e5 Nf3', 'd4 d5', '']);
    expect(listed(browser.open(load))).toEqual([2, 3]);
  });

  test('is back on its board after Undo, and there is no second one', () => {
    put(over());
    again();
    page.run((app) => app.toast())!.action!.run();
    expect(boards()).toEqual(['e4 e5 Nf3']);
    expect(listed()).toEqual([3]);
  });

  test.each([
    ['is on show after Undo when it was looked at where it hung, and not the one that hangs beside it', 1, 1],
    ['does not come before another one that is looked at when Undo is pressed', 0, 0],
  ])('%s', (_, looksAt, onShow) => {
    put(over());
    again();
    page.run(({ workspace }) => workspace.change((now) => resign(played(now, ['d2d4', 'd7d5']))));
    const second = thread().active;
    again();
    expect(boards()).toEqual(['e4 e5 Nf3', 'd4 d5', '']);
    page.run(({ showBoard }) => showBoard(thread().boards[looksAt]!.id));
    page.run((app) => app.toast())!.action!.run();
    expect(boards()).toEqual(['e4 e5 Nf3', 'd4 d5']);
    expect(thread().boards[1]!.id).toBe(second);
    expect(thread().active).toBe(thread().boards[onShow]!.id);
  });

  test('can be played again where it hangs, and is kept once more', () => {
    put(over());
    again();
    page.run(({ workspace, showBoard }) => showBoard(workspace.active().boards[0]!.id));
    again();
    expect(boards()).toEqual(['e4 e5 Nf3', '', '']);
    expect(listed()).toEqual([3]);
  });

  test('is there however often it is played again where it hangs, with every game that was played in between', () => {
    const first = () => page.run(({ workspace, showBoard }) => showBoard(workspace.active().boards[0]!.id));
    const plays = (...moves: readonly string[]) => page.run(({ workspace }) => workspace.change((now) => resign(played(now, moves))));
    put(over());
    again();
    first();
    again();
    plays('d2d4', 'd7d5');
    first();
    again();
    plays('c2c4', 'c7c5');
    first();
    again();
    expect(boards()).toEqual(['e4 e5 Nf3', '', 'c4 c5', 'd4 d5', '']);
    expect(listed()).toEqual([2, 2, 3]);
    expect(new Set(thread().boards.map(({ id }) => id)).size).toBe(5);
    page.run((app) => app.toast())!.action!.run();
    expect(boards()).toEqual(['e4 e5 Nf3', 'c4 c5', 'd4 d5', '']);
  });

  test('is kept once when two windows begin another one at the same time', () => {
    put(over());
    jest.runOnlyPendingTimers();
    const second = browser.open(load);
    again();
    again(second);
    jest.runOnlyPendingTimers();
    for (const window of [page, second]) expect(boards(window)).toEqual(['e4 e5 Nf3', '']);
  });

  test('says that it goes from Games when its board is closed, and Undo brings it back there', () => {
    put(over());
    again();
    const [kept, next] = thread().boards.map(({ id }) => id);
    page.run(({ closeBoard }) => closeBoard(kept!));
    expect([toast().text, boards(), listed()]).toEqual(['Closed, and gone from Games.', [''], []]);
    toast().action!.run();
    expect([boards(), listed(), thread().active]).toEqual([['e4 e5 Nf3', ''], [3], next]);
  });

  test('is kept as well when it was left before the end', () => {
    put(played(gameFrom('p', { color: 'white', level: 3 }), ['e2e4', 'e7e5', 'g1f3', 'b8c6']));
    again();
    expect(boards()).toEqual(['e4 e5 Nf3 Nc6', '']);
    // It is not over, so the page of games does not count it.
    expect(listed()).toEqual([]);
  });

  test('is stepped through on the hosted copy, which says that it analyses none of them', async () => {
    put(over());
    page.run(({ setSite }) => setSite({ hosted: true, access: 'in', players: null }));
    await page.run(({ goThroughIt }) => goThroughIt());
    expect(mockApi.keepGame).not.toHaveBeenCalled();
    expect(thread().boards).toHaveLength(1);
    expect(thread().boards[0]!.line.cursor).toBe(0);
    expect(toast().text).toBe('Practice games are not analysed on this site. You can still step through it.');
  });

  test('says why when the server could not take it', async () => {
    put(over());
    mockApi.keepGame.mockRejectedValue(page.run(({ ApiError }) => new ApiError('bad_request', 'That game cannot be read.', 400)));
    await page.run(({ goThroughIt }) => goThroughIt());
    expect(toast().text).toBe('That game cannot be read.');
    expect(listed()).toEqual([3]);
  });

  test('gets its review although another one began while it was sent', async () => {
    put(over());
    let answer: (kept_: ReturnType<typeof kept>) => void = () => undefined;
    mockApi.keepGame.mockReturnValue(new Promise((done) => (answer = done)));
    const sent = page.run(({ goThroughIt }) => goThroughIt());
    again();
    answer(kept('k1'));
    await sent;
    expect(boards()).toEqual(['e4 e5 Nf3', '', 'e4 e5 Nf3']);
    expect(thread().boards.map(({ subject }) => subject.kind)).toEqual(['play', 'play', 'game']);
    expect(listed()).toEqual([]);
  });
});
